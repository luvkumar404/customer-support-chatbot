import { Prisma } from "@/generated/prisma/client";
import { getPrisma } from "@/lib/prisma";
import { AppError } from "@/lib/errors";
import { TenantRepository } from "./tenant.repository";
import type { AnalyticsRange } from "@/schemas/analytics";
import type { AnalyticsPayload } from "@/types/analytics";

export class AnalyticsRepository extends TenantRepository {
  async report(range: AnalyticsRange) {
    const report = await this.db.analyticsReport.upsert({
      where: {
        organizationId_from_to: {
          organizationId: this.organizationId,
          ...range,
        },
      },
      create: { organizationId: this.organizationId, ...range },
      update: {},
    });
    if (
      report.generatedAt &&
      report.generatedAt.getTime() < Date.now() - 60000 &&
      report.requestedAt <= report.generatedAt
    ) {
      const requestedAt = new Date();
      const refreshed = await this.db.analyticsReport.updateMany({
        where: this.scope({ id: report.id, requestedAt: report.requestedAt }),
        data: { requestedAt },
      });
      if (refreshed.count) report.requestedAt = requestedAt;
    }
    return report;
  }
  async close(customerId: string, id: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Conversation" WHERE id=${id} AND "organizationId"=${this.organizationId} FOR UPDATE`;
      const c = await tx.conversation.findFirst({
        where: this.scope({ id, customerId }),
      });
      if (!c) throw new AppError(404, "Conversation not found.");
      if (c.status === "CLOSED") return { closed: true };
      if (
        c.status !== "AI" ||
        c.turnId ||
        !c.firstResponseAt ||
        c.failedAnswers >= 2
      )
        throw new AppError(
          409,
          "Wait for support to finish before closing this conversation.",
        );
      await tx.conversation.updateMany({
        where: this.scope({ id, customerId }),
        data: {
          status: "CLOSED",
          closedAt: new Date(),
          resolutionMode: c.firstHandoffAt ? "HUMAN" : "AI",
        },
      });
      await tx.realtimeEvent.create({
        data: { organizationId: this.organizationId, conversationId: id },
      });
      return { closed: true };
    });
  }
  async csat(customerId: string, id: string, score?: number, comment = "") {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Conversation" WHERE id=${id} AND "organizationId"=${this.organizationId} FOR UPDATE`;
      const c = await tx.conversation.findFirst({
        where: this.scope({ id, customerId }),
      });
      if (!c) throw new AppError(404, "Conversation not found.");
      if (c.status !== "CLOSED")
        throw new AppError(409, "Rate this conversation after it closes.");
      if (score == null) return { score: c.csatScore };
      if (
        c.csatScore !== null &&
        (c.csatScore !== score || c.csatComment !== comment)
      )
        throw new AppError(409, "This conversation has already been rated.");
      if (c.csatScore === null)
        await tx.conversation.updateMany({
          where: this.scope({ id, customerId }),
          data: { csatScore: score, csatComment: comment, csatAt: new Date() },
        });
      return { score };
    });
  }
  async compute(id: string, range: AnalyticsRange) {
    const generatedAt = new Date();
    const from = new Date(range.from),
      until = new Date(Date.parse(range.to) + 86400000);
    const organizationId = this.organizationId;
    const payload = await this.db.$transaction(
      async (tx) => {
        const cohort = Prisma.sql`"organizationId"=${organizationId} AND "customerId" IS NOT NULL AND "createdAt">=${from} AND "createdAt"<${until}`;
        const [c] = await tx.$queryRaw<
          {
            conversations: number;
            closed: number;
            ai: number;
            handoffs: number;
            first: number | null;
            resolution: number | null;
          }[]
        >`SELECT count(*)::int conversations, count(*) FILTER(WHERE status='CLOSED')::int closed, count(*) FILTER(WHERE status='CLOSED' AND "resolutionMode"='AI' AND "firstHandoffAt" IS NULL)::int ai, count(*) FILTER(WHERE "firstHandoffAt" IS NOT NULL)::int handoffs, avg(EXTRACT(EPOCH FROM ("firstResponseAt"-"createdAt")))::float8 first, avg(EXTRACT(EPOCH FROM ("closedAt"-"createdAt")))::float8 resolution FROM "Conversation" WHERE ${cohort}`;
        const dailyRows = await tx.$queryRaw<
          { date: string; conversations: number }[]
        >`SELECT to_char("createdAt",'YYYY-MM-DD') date, count(*)::int conversations FROM "Conversation" WHERE ${cohort} GROUP BY 1 ORDER BY 1`;
        const daily: AnalyticsPayload["daily"] = [];
        for (let t = from.getTime(); t < until.getTime(); t += 86400000) {
          const date = new Date(t).toISOString().slice(0, 10);
          daily.push({
            date,
            conversations:
              dailyRows.find((r) => r.date === date)?.conversations ?? 0,
          });
        }
        const ticketVolume = await tx.ticket.count({
          where: this.scope({ createdAt: { gte: from, lt: until } }),
        });
        const currentBacklog = await tx.ticket.count({
          where: this.scope({ status: { in: ["OPEN", "PENDING"] } }),
        });
        const [s] = await tx.$queryRaw<
          { responses: number; average: number | null; positive: number }[]
        >`SELECT count(*)::int responses,avg("csatScore")::float8 average,count(*) FILTER(WHERE "csatScore">=4)::int positive FROM "Conversation" WHERE "organizationId"=${organizationId} AND "customerId" IS NOT NULL AND "csatAt">=${from} AND "csatAt"<${until}`;
        const usage = await tx.$queryRaw<
          AnalyticsPayload["usage"]
        >`SELECT provider,model,count(*)::int calls,coalesce(sum("tokensIn"),0)::float8 "tokensIn",coalesce(sum("tokensOut"),0)::float8 "tokensOut",count(*) FILTER(WHERE "tokensIn" IS NULL OR "tokensOut" IS NULL)::int "unknownTokens",coalesce(sum("costUsd"),0)::float8 "knownCostUsd",count(*) FILTER(WHERE "costUsd" IS NULL)::int "unpricedCalls" FROM "UsageEvent" WHERE "organizationId"=${organizationId} AND "createdAt">=${from} AND "createdAt"<${until} GROUP BY provider,model ORDER BY provider,model`;
        return {
          conversations: c.conversations,
          closed: c.closed,
          aiResolutionRate: c.closed ? c.ai / c.closed : null,
          handoffRate: c.conversations ? c.handoffs / c.conversations : null,
          averageFirstResponseSeconds: c.first,
          averageResolutionSeconds: c.resolution,
          ticketVolume,
          currentBacklog,
          csat: {
            responses: s.responses,
            average: s.average,
            positiveRate: s.responses ? s.positive / s.responses : null,
          },
          daily,
          usage,
        };
      },
      { isolationLevel: "RepeatableRead", timeout: 30000 },
    );
    await this.db.analyticsReport.updateMany({
      where: this.scope({
        id,
        OR: [{ generatedAt: null }, { generatedAt: { lt: generatedAt } }],
      }),
      data: {
        payload: payload as Prisma.InputJsonValue,
        generatedAt,
      },
    });
    return payload;
  }
}
export const analyticsDispatchRepository = {
  pending: () =>
    getPrisma().$queryRaw<
      { id: string; organizationId: string; from: string; to: string }[]
    >`SELECT id,"organizationId","from","to" FROM "AnalyticsReport" WHERE "generatedAt" IS NULL OR "generatedAt" < "requestedAt" ORDER BY "requestedAt" LIMIT 20`,
};
