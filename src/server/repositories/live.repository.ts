import type { Prisma } from "@/generated/prisma/client";
import { getPrisma } from "@/lib/prisma";
import { AppError } from "@/lib/errors";
import { TenantRepository } from "@/server/repositories/tenant.repository";
import { chooseAgent, canTransition } from "@/server/services/assignment";
import type { LivePrincipal } from "@/types/live";
import {
  ensureOfflineTicket,
  syncHandoffTicket,
} from "@/server/repositories/ticket-events.repository";
type Tx = Prisma.TransactionClient;

export class LiveRepository extends TenantRepository {
  private async lock(tx: Tx) {
    await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${this.organizationId} FOR UPDATE`;
  }
  private event(tx: Tx, id: string) {
    return tx.realtimeEvent.create({
      data: { organizationId: this.organizationId, conversationId: id },
    });
  }
  private async append(
    tx: Tx,
    id: string,
    role: "CUSTOMER" | "AGENT" | "SYSTEM",
    content: string,
    extra: { clientMessageId?: string; senderMembershipId?: string } = {},
  ) {
    const position = await tx.message.count({
      where: this.scope({ conversationId: id }),
    });
    if (role === "AGENT")
      await tx.conversation.updateMany({
        where: this.scope({ id, firstResponseAt: null }),
        data: { firstResponseAt: new Date() },
      });
    return tx.message.create({
      data: {
        organizationId: this.organizationId,
        conversationId: id,
        position,
        role,
        content,
        ...extra,
      },
    });
  }
  async accessible(id: string, principal: LivePrincipal) {
    const c = await this.db.conversation.findFirst({
      where: this.scope({
        id,
        customerId: { not: null },
        ...(principal.kind === "customer"
          ? { customerId: principal.customerId }
          : {}),
      }),
    });
    if (!c) throw new AppError(404, "Conversation not found.");
    return c;
  }
  async snapshot(id: string, principal: LivePrincipal) {
    await this.accessible(id, principal);
    const c = await this.db.conversation.findFirst({
      where: this.scope({ id }),
      include: {
        ticket: { select: { id: true } },
        messages: {
          where: { organizationId: this.organizationId },
          orderBy: { position: "desc" },
          take: 100,
        },
      },
    });
    if (!c) throw new AppError(404, "Conversation not found.");
    return { ...c, messages: c.messages.reverse() };
  }
  list() {
    return this.db.conversation.findMany({
      where: this.scope({ customerId: { not: null } }),
      orderBy: { updatedAt: "desc" },
      take: 200,
      include: { ticket: { select: { id: true } } },
    });
  }
  async profile(membershipId: string) {
    const profile = await this.db.agentProfile.findFirst({
      where: this.scope({ membershipId }),
    });
    return {
      status: profile?.status ?? "OFFLINE",
      maxConcurrent: profile?.maxConcurrent ?? 3,
    };
  }
  async connection(membershipId: string, id: string, processId: string) {
    // Membership is authenticated by the socket service before every heartbeat.
    await this.db.agentProfile.upsert({
      where: {
        membershipId_organizationId: {
          membershipId,
          organizationId: this.organizationId,
        },
      },
      create: { membershipId, organizationId: this.organizationId },
      update: {},
    });
    await this.db.agentConnection.upsert({
      where: { id, organizationId: this.organizationId, membershipId },
      create: {
        id,
        organizationId: this.organizationId,
        membershipId,
        processId,
        expiresAt: new Date(Date.now() + 45000),
      },
      update: { expiresAt: new Date(Date.now() + 45000) },
    });
  }
  async disconnect(id: string) {
    await this.db.agentConnection.updateMany({
      where: this.scope({ id }),
      data: { expiresAt: new Date(Date.now() + 5000) },
    });
    await this.reconcile();
  }
  async availability(
    membershipId: string,
    status: "ONLINE" | "OFFLINE",
    maxConcurrent: number,
  ) {
    await this.db.$transaction(
      async (tx) => {
        await this.lock(tx);
        await tx.agentProfile.upsert({
          where: {
            membershipId_organizationId: {
              membershipId,
              organizationId: this.organizationId,
            },
          },
          create: {
            membershipId,
            organizationId: this.organizationId,
            status,
            maxConcurrent,
          },
          update: { status, maxConcurrent },
        });
        await this.assign(tx);
      },
      { timeout: 15000 },
    );
    return this.profile(membershipId);
  }
  private async assign(tx: Tx) {
    // Retry persisted escalation intent without discarding a completed AI answer.
    const automatic = await tx.conversation.findMany({
      where: this.scope({
        status: "AI",
        customerId: { not: null },
        failedAnswers: { gte: 2 },
      }),
    });
    for (const c of automatic) {
      await tx.conversation.update({
        where: {
          id_organizationId: { id: c.id, organizationId: this.organizationId },
        },
        data: {
          status: "WAITING_HUMAN",
          handoffAt: new Date(),
          firstHandoffAt: c.firstHandoffAt ?? new Date(),
          handoffReason: c.handoffReason ?? "repeated_failed_answers",
          assignedAgentId: null,
          turnId: null,
          busyUntil: null,
        },
      });
      await this.append(
        tx,
        c.id,
        "SYSTEM",
        "A human support agent has been requested.",
      );
      await this.event(tx, c.id);
    }
    const profiles = await tx.agentProfile.findMany({
      where: this.scope({
        status: "ONLINE",
        membership: {
          agentConnections: {
            some: {
              organizationId: this.organizationId,
              expiresAt: { gt: new Date() },
            },
          },
        },
      }),
    });
    const eligible = new Set(profiles.map((a) => a.membershipId));
    const active = await tx.conversation.findMany({
      where: this.scope({ customerId: { not: null }, status: "HUMAN" }),
      select: { id: true, assignedAgentId: true },
    });
    for (const c of active) {
      if (c.assignedAgentId && eligible.has(c.assignedAgentId)) continue;
      await tx.conversation.update({
        where: {
          id_organizationId: { id: c.id, organizationId: this.organizationId },
        },
        data: { status: "WAITING_HUMAN", assignedAgentId: null },
      });
      await this.append(
        tx,
        c.id,
        "SYSTEM",
        "Your conversation is waiting for an available agent.",
      );
      await this.event(tx, c.id);
    }
    const agents = profiles.map((a) => ({
      ...a,
      load: active.filter((c) => c.assignedAgentId === a.membershipId).length,
    }));
    const waiting = await tx.conversation.findMany({
      where: this.scope({ customerId: { not: null }, status: "WAITING_HUMAN" }),
      orderBy: [{ handoffAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    });
    for (const c of waiting) {
      const agent = chooseAgent(agents);
      if (!agent) {
        await ensureOfflineTicket(tx, this.organizationId, c.id);
        continue;
      }
      await tx.conversation.update({
        where: {
          id_organizationId: { id: c.id, organizationId: this.organizationId },
        },
        data: { status: "HUMAN", assignedAgentId: agent.membershipId },
      });
      await tx.agentProfile.updateMany({
        where: this.scope({ membershipId: agent.membershipId }),
        data: { lastAssignedAt: new Date() },
      });
      await syncHandoffTicket(
        tx,
        this.organizationId,
        c.id,
        "PENDING",
        agent.membershipId,
      );
      await this.append(
        tx,
        c.id,
        "SYSTEM",
        "A support agent has joined the conversation.",
      );
      await this.event(tx, c.id);
      agent.load++;
      agent.lastAssignedAt = new Date();
    }
  }
  async reconcile() {
    await this.db.$transaction(
      async (tx) => {
        await this.lock(tx);
        await this.assign(tx);
      },
      { timeout: 20000 },
    );
  }
  async handoff(
    customerId: string,
    id?: string,
    reason = "customer_requested",
  ) {
    const conversationId = await this.db.$transaction(
      async (tx) => {
        await this.lock(tx);
        if (!id)
          id = (
            await tx.conversation.create({
              data: { organizationId: this.organizationId, customerId },
            })
          ).id;
        await tx.$queryRaw`SELECT "id" FROM "Conversation" WHERE "id" = ${id} AND "organizationId" = ${this.organizationId} FOR UPDATE`;
        const c = await tx.conversation.findFirst({
          where: this.scope({ id, customerId }),
        });
        if (!c) throw new AppError(404, "Conversation not found.");
        if (c.status === "CLOSED")
          throw new AppError(
            409,
            "This conversation is closed. Start a new chat.",
          );
        if (canTransition(c.status, "handoff")) {
          await tx.conversation.update({
            where: {
              id_organizationId: { id, organizationId: this.organizationId },
            },
            data: {
              status: "WAITING_HUMAN",
              handoffAt: new Date(),
              firstHandoffAt: c.firstHandoffAt ?? new Date(),
              handoffReason: reason,
              assignedAgentId: null,
              turnId: null,
              busyUntil: null,
            },
          });
          await this.append(
            tx,
            id,
            "SYSTEM",
            "A human support agent has been requested.",
          );
          await this.event(tx, id);
        }
        await this.assign(tx);
        return id;
      },
      { timeout: 20000 },
    );
    return conversationId;
  }
  async failure(customerId: string, id: string) {
    const result = await this.db.conversation.updateMany({
      where: this.scope({ id, customerId, status: "AI" }),
      data: {
        failedAnswers: { increment: 1 },
        handoffReason: "repeated_failed_answers",
      },
    });
    if (!result.count) return;
    const c = await this.db.conversation.findFirst({
      where: this.scope({ id, customerId }),
    });
    if (c && c.failedAnswers >= 2)
      await this.handoff(customerId, id, "repeated_failed_answers");
  }
  async send(
    principal: LivePrincipal,
    input: { conversationId: string; clientMessageId: string; content: string },
  ) {
    return this.db.$transaction(async (tx) => {
      await this.lock(tx);
      const c = await tx.conversation.findFirst({
        where: this.scope({
          id: input.conversationId,
          customerId: { not: null },
          ...(principal.kind === "customer"
            ? { customerId: principal.customerId }
            : {}),
        }),
      });
      if (!c) throw new AppError(404, "Conversation not found.");
      const role = principal.kind === "agent" ? "AGENT" : "CUSTOMER";
      const senderMembershipId =
        principal.kind === "agent" ? principal.actor.membershipId : null;
      const previous = await tx.message.findFirst({
        where: this.scope({
          conversationId: c.id,
          clientMessageId: input.clientMessageId,
        }),
      });
      if (previous) {
        if (
          previous.role !== role ||
          previous.senderMembershipId !== senderMembershipId ||
          previous.content !== input.content
        )
          throw new AppError(409, "Message identifier was already used.");
        return previous.id;
      }
      if (
        principal.kind === "agent"
          ? c.status !== "HUMAN" ||
            c.assignedAgentId !== principal.actor.membershipId
          : !["WAITING_HUMAN", "HUMAN"].includes(c.status)
      )
        throw new AppError(
          409,
          "This conversation is not available for your reply.",
        );
      const message = await this.append(tx, c.id, role, input.content, {
        clientMessageId: input.clientMessageId,
        ...(senderMembershipId ? { senderMembershipId } : {}),
      });
      await tx.conversation.update({
        where: {
          id_organizationId: { id: c.id, organizationId: this.organizationId },
        },
        data: { updatedAt: new Date() },
      });
      await this.event(tx, c.id);
      return message.id;
    });
  }
  async transition(
    membershipId: string,
    isAdmin: boolean,
    id: string,
    action: "return_ai" | "close",
  ) {
    await this.db.$transaction(
      async (tx) => {
        await this.lock(tx);
        await tx.$queryRaw`SELECT "id" FROM "Conversation" WHERE "id" = ${id} AND "organizationId" = ${this.organizationId} FOR UPDATE`;
        const c = await tx.conversation.findFirst({
          where: this.scope({ id, customerId: { not: null } }),
        });
        if (!c) throw new AppError(404, "Conversation not found.");
        if (
          c.assignedAgentId !== membershipId &&
          !(isAdmin && c.status === "WAITING_HUMAN" && action === "close")
        )
          throw new AppError(
            403,
            "Only the assigned agent can update this conversation.",
          );
        if (!canTransition(c.status, action))
          throw new AppError(
            409,
            "This conversation cannot make that transition.",
          );
        await tx.conversation.update({
          where: {
            id_organizationId: { id, organizationId: this.organizationId },
          },
          data: {
            status: action === "close" ? "CLOSED" : "AI",
            ...(action === "close"
              ? { closedAt: new Date(), resolutionMode: "HUMAN" }
              : {}),
            assignedAgentId: null,
            failedAnswers: 0,
            turnId: null,
            busyUntil: null,
          },
        });
        if (action === "close") {
          const actor = await tx.membership.findFirst({
            where: this.scope({ id: membershipId }),
            select: { user: { select: { name: true } } },
          });
          await syncHandoffTicket(
            tx,
            this.organizationId,
            id,
            "RESOLVED",
            undefined,
            {
              actorId: membershipId,
              actorName: actor?.user.name ?? "Support agent",
            },
          );
        }
        await this.append(
          tx,
          id,
          "SYSTEM",
          action === "close"
            ? "This conversation has been closed."
            : "This conversation was returned to the AI assistant.",
        );
        await this.event(tx, id);
        await this.assign(tx);
      },
      { timeout: 20000 },
    );
  }
}

// Infrastructure scans use tenant IDs from persisted records, never client input.
export const liveDispatchRepository = {
  pending() {
    return getPrisma().realtimeEvent.findMany({
      where: { publishedAt: null },
      orderBy: { id: "asc" },
      take: 200,
    });
  },
  published(ids: bigint[]) {
    return getPrisma().realtimeEvent.updateMany({
      where: { id: { in: ids } },
      data: { publishedAt: new Date() },
    });
  },
  async organizations() {
    const rows = await getPrisma().$queryRaw<
      { organizationId: string }[]
    >`SELECT DISTINCT "organizationId" FROM "Conversation" WHERE ("status" IN ('HUMAN', 'WAITING_HUMAN') OR ("status" = 'AI' AND "failedAnswers" >= 2)) AND "customerId" IS NOT NULL`;
    return rows.map((r) => r.organizationId);
  },
  cleanup() {
    return getPrisma().agentConnection.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
  },
  removeProcess(processId: string) {
    return getPrisma().agentConnection.deleteMany({ where: { processId } });
  },
  prune() {
    return getPrisma().realtimeEvent.deleteMany({
      where: { publishedAt: { lt: new Date(Date.now() - 86400000) } },
    });
  },
};
