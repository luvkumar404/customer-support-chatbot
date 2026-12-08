import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { getPrisma } from "@/lib/prisma";
import { AnalyticsRepository } from "@/server/repositories/analytics.repository";
import { dispatchAnalyticsReports } from "@/server/workers/analytics.worker";
import { analyticsReport } from "@/server/services/analytics.service";
import { ChatRepository } from "@/server/repositories/chat.repository";
import type { Actor } from "@/types/auth";
const db = getPrisma();
const orgs: string[] = [];
let customerId: string,
  foreignCustomerId: string,
  aiId: string,
  humanId: string,
  openId: string;
let actor: Actor;
let userId: string;
const range = { from: "2026-01-01", to: "2026-01-01" };
const at = (seconds: number) =>
  new Date(Date.parse("2026-01-01T00:00:00Z") + seconds * 1000);
beforeAll(async () => {
  for (let i = 0; i < 2; i++)
    orgs.push(
      (
        await db.organization.create({
          data: { name: "Analytics fixture", slug: randomUUID() },
        })
      ).id,
    );
  userId = (
    await db.user.create({
      data: {
        name: "Analyst",
        email: `${randomUUID()}@example.test`,
        passwordHash: "test",
      },
    })
  ).id;
  const membership = await db.membership.create({
    data: { organizationId: orgs[0], userId, role: "OWNER" },
  });
  actor = {
    organizationId: orgs[0],
    userId,
    membershipId: membership.id,
    role: "OWNER",
  };
  customerId = (
    await db.customer.create({
      data: { organizationId: orgs[0], origin: "https://example.test" },
    })
  ).id;
  foreignCustomerId = (
    await db.customer.create({
      data: { organizationId: orgs[1], origin: "https://example.test" },
    })
  ).id;
  aiId = (
    await db.conversation.create({
      data: {
        organizationId: orgs[0],
        customerId,
        createdAt: at(0),
        firstResponseAt: at(2),
        closedAt: at(10),
        status: "CLOSED",
        resolutionMode: "AI",
        csatScore: 5,
        csatComment: "",
        csatAt: at(15),
      },
    })
  ).id;
  humanId = (
    await db.conversation.create({
      data: {
        organizationId: orgs[0],
        customerId,
        createdAt: at(0),
        firstResponseAt: at(4),
        closedAt: at(20),
        firstHandoffAt: at(1),
        status: "CLOSED",
        resolutionMode: "HUMAN",
        csatScore: 1,
        csatComment: "",
        csatAt: at(25),
      },
    })
  ).id;
  openId = (
    await db.conversation.create({
      data: { organizationId: orgs[0], customerId, createdAt: at(0) },
    })
  ).id;
  await db.conversation.create({
    data: {
      organizationId: orgs[1],
      customerId: foreignCustomerId,
      createdAt: at(0),
      status: "CLOSED",
      closedAt: at(100),
      resolutionMode: "AI",
    },
  });
  const admin = await db.conversation.create({
    data: { organizationId: orgs[0], createdById: userId, createdAt: at(0) },
  });
  await db.conversation.create({
    data: {
      organizationId: orgs[0],
      customerId,
      createdAt: new Date("2026-01-02T00:00:00Z"),
    },
  });
  await db.ticket.createMany({
    data: [
      { organizationId: orgs[0], subject: "New", createdAt: at(0) },
      {
        organizationId: orgs[0],
        subject: "Resolved",
        createdAt: at(1),
        status: "RESOLVED",
      },
      {
        organizationId: orgs[0],
        subject: "Older backlog",
        createdAt: new Date("2025-12-31T00:00:00Z"),
        status: "PENDING",
      },
    ],
  });
  await db.usageEvent.createMany({
    data: [
      {
        organizationId: orgs[0],
        conversationId: aiId,
        provider: "openai",
        model: "test",
        tokensIn: 100,
        tokensOut: 20,
        costUsd: "0.01",
        latencyMs: 100,
        createdAt: at(2),
      },
      {
        organizationId: orgs[0],
        conversationId: admin.id,
        provider: "openai",
        model: "test",
        latencyMs: 100,
        createdAt: at(3),
      },
    ],
  });
});
afterAll(async () => {
  await db.organization.deleteMany({ where: { id: { in: orgs } } });
  if (userId) await db.user.delete({ where: { id: userId } });
  await db.$disconnect();
});
it("worker report matches seeded outcomes, dates, CSAT, ticket backlog and usage", async () => {
  expect(await analyticsReport(actor, range)).toMatchObject({
    status: "pending",
    payload: null,
  });
  await dispatchAnalyticsReports();
  const report = await analyticsReport(actor, range);
  expect(report.status).toBe("ready");
  expect(report.payload).toMatchObject({
    conversations: 3,
    closed: 2,
    aiResolutionRate: 0.5,
    handoffRate: 1 / 3,
    averageFirstResponseSeconds: 3,
    averageResolutionSeconds: 15,
    ticketVolume: 2,
    currentBacklog: 2,
    csat: { responses: 2, average: 3, positiveRate: 0.5 },
    daily: [{ date: "2026-01-01", conversations: 3 }],
    usage: [
      {
        provider: "openai",
        calls: 2,
        tokensIn: 100,
        tokensOut: 20,
        unknownTokens: 1,
        knownCostUsd: 0.01,
        unpricedCalls: 1,
      },
    ],
  });
  const foreign = await new AnalyticsRepository(orgs[1]).report(range);
  await new AnalyticsRepository(orgs[1]).compute(foreign.id, range);
  expect(
    (await analyticsReport({ ...actor, organizationId: orgs[1] }, range))
      .payload?.conversations,
  ).toBe(1);
});
it("rejects agent analytics access before reading cached data", async () => {
  await expect(
    analyticsReport({ ...actor, role: "AGENT" }, range),
  ).rejects.toMatchObject({ status: 403 });
});
it("returns null averages and rates for empty cohorts", async () => {
  const repo = new AnalyticsRepository(orgs[0]);
  const r = { from: "2025-01-01", to: "2025-01-02" };
  const report = await repo.report(r);
  expect(await repo.compute(report.id, r)).toMatchObject({
    conversations: 0,
    averageFirstResponseSeconds: null,
    averageResolutionSeconds: null,
    aiResolutionRate: null,
    csat: { average: null, responses: 0 },
    daily: [
      { date: r.from, conversations: 0 },
      { date: r.to, conversations: 0 },
    ],
  });
});
it("accepts CSAT only on owned closed conversations and makes identical retries safe", async () => {
  const repo = new AnalyticsRepository(orgs[0]);
  await expect(repo.csat(foreignCustomerId, aiId, 5)).rejects.toMatchObject({
    status: 404,
  });
  await expect(repo.csat(customerId, openId, 5)).rejects.toMatchObject({
    status: 409,
  });
  expect(await repo.csat(customerId, aiId, 5, "")).toEqual({ score: 5 });
  await expect(repo.csat(customerId, aiId, 4, "")).rejects.toMatchObject({
    status: 409,
  });
  expect(await repo.csat(customerId, humanId)).toEqual({ score: 1 });
});
it("closes answered AI conversations and saves exactly one concurrent rating", async () => {
  const repo = new AnalyticsRepository(orgs[0]);
  await expect(repo.close(customerId, openId)).rejects.toMatchObject({
    status: 409,
  });
  await db.conversation.update({
    where: { id: openId },
    data: { firstResponseAt: at(5) },
  });
  expect(await repo.close(customerId, openId)).toEqual({ closed: true });
  expect(await repo.close(customerId, openId)).toEqual({ closed: true });
  const ratings = await Promise.allSettled([
    repo.csat(customerId, openId, 4, "Good"),
    repo.csat(customerId, openId, 2, "Poor"),
  ]);
  expect(ratings.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(
    await db.conversation.findUnique({ where: { id: openId } }),
  ).toMatchObject({
    status: "CLOSED",
    resolutionMode: "AI",
    closedAt: expect.any(Date),
  });
});

it("records the first AI response once and closes only after the active turn finishes", async () => {
  const chat = new ChatRepository(orgs[0]);
  const turn = await chat.begin({ customerId });
  const repo = new AnalyticsRepository(orgs[0]);
  await expect(repo.close(customerId, turn.id)).rejects.toMatchObject({
    status: 409,
  });
  const data = {
    question: "Help",
    answer: "Here is help",
    sources: [
      {
        number: 1,
        sourceId: "s",
        chunkId: "c",
        title: "Guide",
        content: "Help",
        similarity: 1,
      },
    ],
    provider: "none",
    model: "none",
    latencyMs: 10,
  };
  const message = await chat.finish(turn, data);
  const next = await chat.begin({ customerId }, turn.id);
  await chat.finish(next, data);
  const conversation = await db.conversation.findUniqueOrThrow({
    where: { id: turn.id },
  });
  expect(conversation.firstResponseAt).toEqual(message.createdAt);
  expect(
    (
      await db.usageEvent.findFirstOrThrow({
        where: { conversationId: turn.id },
      })
    ).costUsd?.toString(),
  ).toBe("0");
  expect(await repo.close(customerId, turn.id)).toEqual({ closed: true });
});
