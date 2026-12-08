import { randomUUID } from "node:crypto";
import { estimateUsageCost } from "@/lib/usage-cost";
import { Prisma } from "@/generated/prisma/client";
import { TenantRepository } from "@/server/repositories/tenant.repository";
import { AppError } from "@/lib/errors";
import type { Citation, ProviderName } from "@/types/chat";

export type ChatIdentity = string | { customerId: string };
function owner(identity: ChatIdentity) {
  return typeof identity === "string"
    ? { createdById: identity, customerId: null }
    : { createdById: null, customerId: identity.customerId };
}

export class ChatRepository extends TenantRepository {
  async nearest(
    vector: number[],
    model: string,
    take: number,
    threshold: number,
  ) {
    // Materialize the tenant/model subset before ranking: approximate-index filtering
    // must never hide relevant passages in small workspaces.
    return this.db.$queryRaw<Omit<Citation, "number">[]>`
      WITH eligible AS MATERIALIZED (
        SELECT c."id" AS "chunkId", c."sourceId", c."content", s."title", c."embedding"
        FROM "Chunk" c JOIN "KnowledgeSource" s
          ON s."id" = c."sourceId" AND s."organizationId" = c."organizationId"
        WHERE c."organizationId" = ${this.organizationId}
          AND s."status" = 'READY' AND s."deletedAt" IS NULL
          AND c."generation" = s."generation" AND s."embeddingModel" = ${model}
      ), ranked AS (
        SELECT "chunkId", "sourceId", "content", "title",
          1 - ("embedding" <=> ${JSON.stringify(vector)}::vector) AS similarity
        FROM eligible
      ) SELECT * FROM ranked WHERE similarity >= ${threshold}
        ORDER BY similarity DESC, "chunkId" ASC LIMIT ${take}`;
  }
  async settings() {
    const org = await this.db.organization.findUnique({
      where: { id: this.organizationId },
      select: { settings: true },
    });
    if (!org) throw new AppError(404, "Organization not found.");
    return org.settings;
  }
  async updateSettings(order: ProviderName[]) {
    await this.db
      .$executeRaw`UPDATE "Organization" SET "settings" = jsonb_set("settings", '{chat}', ${JSON.stringify({ providerOrder: order })}::jsonb, true), "updatedAt" = NOW() WHERE "id" = ${this.organizationId}`;
  }
  list(userId: string) {
    return this.db.conversation.findMany({
      where: this.scope({ createdById: userId }),
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: { id: true, createdAt: true },
    });
  }
  async history(id: string, identity: ChatIdentity) {
    const conversation = await this.db.conversation.findFirst({
      where: this.scope({ id, ...owner(identity) }),
    });
    if (!conversation) throw new AppError(404, "Conversation not found.");
    const messages = await this.db.message.findMany({
      where: this.scope({ conversationId: id }),
      orderBy: { position: "desc" },
      take: 100,
    });
    return { conversation, messages: messages.reverse() };
  }
  async begin(identity: ChatIdentity, id?: string) {
    const ownership = owner(identity);
    return this.db.$transaction(async (tx) => {
      if (!id) {
        const conversation = await tx.conversation.create({
          data: { organizationId: this.organizationId, ...ownership },
        });
        id = conversation.id;
      }
      await tx.$queryRaw`SELECT "id" FROM "Conversation" WHERE "id" = ${id} AND "organizationId" = ${this.organizationId} FOR UPDATE`;
      const conversation = await tx.conversation.findFirst({
        where: this.scope({ id, ...ownership }),
      });
      if (!conversation) throw new AppError(404, "Conversation not found.");
      if (conversation.status !== "AI")
        throw new AppError(409, "This conversation is no longer in AI mode.");
      if (conversation.busyUntil && conversation.busyUntil > new Date())
        throw new AppError(409, "Wait for the current answer to finish.");
      const turnId = randomUUID();
      await tx.conversation.update({
        where: {
          id_organizationId: { id, organizationId: this.organizationId },
        },
        data: { turnId, busyUntil: new Date(Date.now() + 180000) },
      });
      const history = await tx.message.findMany({
        where: this.scope({ conversationId: id }),
        orderBy: { position: "desc" },
        take: 12,
      });
      return { id, turnId, history: history.reverse() };
    });
  }
  async finish(
    turn: { id: string; turnId: string },
    data: {
      question: string;
      answer: string;
      sources: Citation[];
      provider: string;
      model: string;
      tokensIn?: number;
      tokensOut?: number;
      latencyMs: number;
    },
  ) {
    return this.db.$transaction(async (tx) => {
      const claimed = await tx.conversation.updateMany({
        where: this.scope({ id: turn.id, turnId: turn.turnId, status: "AI" }),
        data: { turnId: null, busyUntil: null },
      });
      if (claimed.count !== 1)
        throw new AppError(409, "This answer expired. Please retry.");
      const count = await tx.message.count({
        where: this.scope({ conversationId: turn.id }),
      });
      const base = {
        organizationId: this.organizationId,
        conversationId: turn.id,
      };
      await tx.message.create({
        data: {
          ...base,
          position: count,
          role: "CUSTOMER",
          content: data.question,
        },
      });
      const message = await tx.message.create({
        data: {
          ...base,
          position: count + 1,
          role: "AI",
          content: data.answer,
          sources: data.sources as unknown as Prisma.InputJsonValue,
          tokens: data.tokensOut,
        },
      });
      await tx.usageEvent.create({
        data: {
          ...base,
          provider: data.provider,
          model: data.model,
          tokensIn: data.tokensIn,
          tokensOut: data.tokensOut,
          latencyMs: data.latencyMs,
          costUsd: estimateUsageCost(
            data.provider,
            data.model,
            data.tokensIn,
            data.tokensOut,
          ),
        },
      });
      const conversation = await tx.conversation.findFirst({
        where: this.scope({ id: turn.id }),
        select: { customerId: true },
      });
      if (conversation?.customerId) {
        await tx.conversation.updateMany({
          where: this.scope({ id: turn.id, firstResponseAt: null }),
          data: { firstResponseAt: message.createdAt },
        });
        await tx.conversation.updateMany({
          where: this.scope({ id: turn.id }),
          data: {
            failedAnswers: data.sources.length ? 0 : 2,
            ...(!data.sources.length
              ? { handoffReason: "low_confidence" }
              : {}),
          },
        });
        await tx.realtimeEvent.create({
          data: {
            organizationId: this.organizationId,
            conversationId: turn.id,
          },
        });
      }
      return message;
    });
  }
  release(turn: { id: string; turnId: string }) {
    return this.db.conversation.updateMany({
      where: this.scope({ id: turn.id, turnId: turn.turnId }),
      data: { turnId: null, busyUntil: null },
    });
  }
}
