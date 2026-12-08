import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { encode } from "next-auth/jwt";
import { io, type Socket } from "socket.io-client";
import { getPrisma } from "@/lib/prisma";
import { getRedis } from "@/lib/redis";
import { getAuthEnv } from "@/lib/env";
import { createLiveServer } from "@/server/websocket/server";
import { LiveRepository } from "@/server/repositories/live.repository";
import { ChatRepository } from "@/server/repositories/chat.repository";
import {
  createWidgetSession,
  authenticateWidget,
  prepareWidgetChat,
} from "@/server/services/widget.service";
import { signCustomerSocketToken } from "@/lib/live-token";
import {
  agentPrincipal,
  setAvailability,
  transitionConversation,
} from "@/server/services/live.service";
import { socketCall } from "@/lib/live-client";
import { defaultWidgetSettings } from "@/schemas/widget";
import { startChatFixture } from "../helpers/chat-fixture.mjs";
import type { Actor } from "@/types/auth";
import type { LiveSnapshot } from "@/types/live";
const orgs: string[] = [];
const users: string[] = [];
const sockets: Socket[] = [];
let first: Awaited<ReturnType<typeof createLiveServer>>;
let second: Awaited<ReturnType<typeof createLiveServer>>;
let fixture: Awaited<ReturnType<typeof startChatFixture>>;
const origin = "http://localhost:3000";
const host = "https://customer.example";
async function account(orgId?: string): Promise<Actor> {
  const db = getPrisma();
  const user = await db.user.create({
    data: {
      email: `${randomUUID()}@example.test`,
      name: "Live test",
      passwordHash: "not-a-login-hash",
    },
  });
  users.push(user.id);
  if (!orgId) {
    const org = await db.organization.create({
      data: {
        name: "Live test",
        slug: randomUUID(),
        settings: {
          widget: {
            ...defaultWidgetSettings,
            enabled: true,
            allowedOrigins: [host],
          },
        },
      },
    });
    orgId = org.id;
    orgs.push(orgId);
  }
  const member = await db.membership.create({
    data: { userId: user.id, organizationId: orgId, role: "AGENT" },
  });
  return {
    userId: user.id,
    organizationId: orgId,
    membershipId: member.id,
    role: "AGENT",
  };
}
async function cookie(actor: Actor) {
  return `authjs.session-token=${await encode({ secret: getAuthEnv().AUTH_SECRET, salt: "authjs.session-token", token: { sub: actor.userId, organizationId: actor.organizationId }, maxAge: 3600 })}`;
}
async function connect(server: typeof first, auth: object, headerCookie = "") {
  const socket = io(`http://127.0.0.1:${server.port}`, {
    transports: ["websocket"],
    auth,
    extraHeaders: { origin, cookie: headerCookie },
    reconnection: false,
  });
  sockets.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
  });
  return socket;
}
async function customer(actor: Actor) {
  const org = await getPrisma().organization.findUniqueOrThrow({
    where: { id: actor.organizationId },
  });
  const session = await createWidgetSession({
    key: org.widgetKey,
    parentOrigin: host,
  });
  const claims = await authenticateWidget(session.token);
  return {
    ...session,
    claims,
    principal: { kind: "customer" as const, ...claims },
    repo: new LiveRepository(actor.organizationId),
  };
}
beforeAll(async () => {
  vi.stubEnv("SOCKET_REDIS_PREFIX", `live-test-${randomUUID()}`);
  vi.stubEnv("WIDGET_RATE_PREFIX", `live-test-${randomUUID()}`);
  vi.stubEnv("WIDGET_CHAT_LIMIT", "100");
  vi.stubEnv("WIDGET_READ_LIMIT", "1000");
  fixture = await startChatFixture();
  vi.stubEnv("OPENAI_API_KEY", "test-only");
  vi.stubEnv("OPENAI_BASE_URL", `${fixture.url}/v1`);
  first = await createLiveServer({ port: 0 });
  second = await createLiveServer({ port: 0 });
}, 30000);
afterAll(async () => {
  for (const socket of sockets) socket.disconnect();
  await first?.close();
  await second?.close();
  await getPrisma().organization.deleteMany({ where: { id: { in: orgs } } });
  await getPrisma().user.deleteMany({ where: { id: { in: users } } });
  await fixture?.close();
  getRedis().disconnect();
  await getPrisma().$disconnect();
  vi.unstubAllEnvs();
}, 30000);
describe("live handoff with real Socket.IO and Redis across two servers", () => {
  it("keeps a completed answer when immediate assignment fails and retries persisted escalation", async () => {
    const a = await account();
    const c = await customer(a);
    const handoff = vi
      .spyOn(LiveRepository.prototype, "handoff")
      .mockRejectedValueOnce(new Error("temporary assignment outage"));
    let events;
    try {
      events = await Array.fromAsync(
        await prepareWidgetChat(
          c.token,
          { question: "Unknown astronomy" },
          new AbortController().signal,
        ),
      );
    } finally {
      handoff.mockRestore();
    }
    expect(events.at(-1)).toMatchObject({
      type: "done",
      handoffSuggested: true,
    });
    const meta = events.find((e) => e.type === "meta");
    if (meta?.type !== "meta") throw new Error("No conversation");
    await c.repo.reconcile();
    expect(
      (await c.repo.accessible(meta.conversationId, c.principal)).status,
    ).toBe("WAITING_HUMAN");
  });
  it("authenticates agent cookies and customer tokens, persists replies, and notifies across the Redis adapter", async () => {
    const agent = await account();
    const c = await customer(agent);
    const agentCookie = await cookie(agent);
    const agentSocket = await connect(first, { kind: "agent" }, agentCookie);
    await socketCall(agentSocket, "availability:set", {
      status: "ONLINE",
      maxConcurrent: 1,
    });
    const id = await c.repo.handoff(c.claims.customerId);
    const customerSocket = await connect(second, {
      kind: "customer",
      token: signCustomerSocketToken(c.claims),
    });
    expect(
      (
        await socketCall<LiveSnapshot>(agentSocket, "conversation:join", {
          conversationId: id,
        })
      ).conversation,
    ).toMatchObject({ status: "HUMAN", assignedAgentId: agent.membershipId });
    await socketCall(customerSocket, "conversation:join", {
      conversationId: id,
    });
    let notified = false;
    agentSocket.on("conversation:changed", (event) => {
      if (event.conversationId === id) notified = true;
    });
    const input = {
      conversationId: id,
      clientMessageId: randomUUID(),
      content: "Can you help with my order?",
    };
    await socketCall(customerSocket, "message:send", input);
    await socketCall(customerSocket, "message:send", input);
    await expect.poll(() => notified, { timeout: 5000 }).toBe(true);
    expect(
      await getPrisma().message.count({
        where: {
          organizationId: agent.organizationId,
          clientMessageId: input.clientMessageId,
        },
      }),
    ).toBe(1);
    const reply = await socketCall<LiveSnapshot>(agentSocket, "message:send", {
      conversationId: id,
      clientMessageId: randomUUID(),
      content: "Yes, I can help you.",
    });
    expect(reply.messages.at(-1)).toMatchObject({
      role: "AGENT",
      content: "Yes, I can help you.",
    });
    let typing = false;
    customerSocket.on("typing", (data) => {
      if (data.kind === "agent") typing = data.active;
    });
    await socketCall(agentSocket, "typing:set", {
      conversationId: id,
      active: true,
    });
    await expect.poll(() => typing).toBe(true);
    const other = await customer(agent);
    const foreignAgent = await account();
    await expect(connect(first, { kind: "agent" })).rejects.toThrow();
    const foreignSocket = await connect(
      second,
      { kind: "agent" },
      await cookie(foreignAgent),
    );
    await expect(
      socketCall(foreignSocket, "conversation:join", { conversationId: id }),
    ).rejects.toThrow("not found");
    const otherSocket = await connect(second, {
      kind: "customer",
      token: signCustomerSocketToken(other.claims),
    });
    await expect(
      socketCall(otherSocket, "conversation:join", { conversationId: id }),
    ).rejects.toThrow("not found");
    await socketCall(agentSocket, "conversation:transition", {
      conversationId: id,
      action: "return_ai",
    });
    await expect(
      socketCall(agentSocket, "message:send", {
        conversationId: id,
        clientMessageId: randomUUID(),
        content: "Forbidden after return",
      }),
    ).rejects.toThrow();
    const again = await c.repo.handoff(c.claims.customerId, id);
    expect(again).toBe(id);
    await socketCall(agentSocket, "conversation:transition", {
      conversationId: id,
      action: "close",
    });
    expect(
      (
        await socketCall<LiveSnapshot>(customerSocket, "conversation:join", {
          conversationId: id,
        })
      ).conversation.status,
    ).toBe("CLOSED");
    await expect(c.repo.handoff(c.claims.customerId, id)).rejects.toMatchObject(
      { status: 409 },
    );
    await getPrisma().membership.delete({ where: { id: agent.membershipId } });
    await expect(socketCall(agentSocket, "inbox:get", {})).rejects.toThrow();
  });
  it("serializes capacity checks, queues excess customers, and creates one automatic ticket", async () => {
    const a = await account();
    const b = await account(a.organizationId);
    const repo = new LiveRepository(a.organizationId);
    for (const agent of [a, b]) {
      await repo.connection(agent.membershipId, randomUUID(), "capacity-test");
      await setAvailability(agentPrincipal(agent), {
        status: "ONLINE",
        maxConcurrent: 1,
      });
    }
    const customers = await Promise.all([
      customer(a),
      customer(a),
      customer(a),
    ]);
    const ids = await Promise.all(
      customers.map((c) => repo.handoff(c.claims.customerId)),
    );
    const rows = await getPrisma().conversation.findMany({
      where: { organizationId: a.organizationId, id: { in: ids } },
    });
    expect(rows.filter((c) => c.status === "HUMAN")).toHaveLength(2);
    expect(rows.filter((c) => c.status === "WAITING_HUMAN")).toHaveLength(1);
    expect(
      new Set(
        rows.filter((c) => c.status === "HUMAN").map((c) => c.assignedAgentId),
      ).size,
    ).toBe(2);
    const waiting = rows.find((c) => c.status === "WAITING_HUMAN")!;
    const c = customers.find(
      (c) => c.claims.customerId === waiting.customerId,
    )!;
    await repo.handoff(c.claims.customerId, waiting.id);
    expect(
      await getPrisma().ticket.count({
        where: { organizationId: a.organizationId, conversationId: waiting.id },
      }),
    ).toBe(1);
    const served = rows.find((c) => c.assignedAgentId === a.membershipId)!;
    await transitionConversation(agentPrincipal(a), {
      conversationId: served.id,
      action: "close",
    });
    expect(
      (await repo.accessible(waiting.id, c.principal)).assignedAgentId,
    ).toBe(a.membershipId);
  });
  it("handles multiple tabs, offline reassignment, and removed memberships without losing history", async () => {
    const a = await account();
    const b = await account(a.organizationId);
    const c = await customer(a);
    const one = await connect(first, { kind: "agent" }, await cookie(a));
    const two = await connect(second, { kind: "agent" }, await cookie(a));
    const backup = await connect(second, { kind: "agent" }, await cookie(b));
    await socketCall(one, "availability:set", {
      status: "ONLINE",
      maxConcurrent: 1,
    });
    const id = await c.repo.handoff(c.claims.customerId);
    one.disconnect();
    await new Promise((r) => setTimeout(r, 200));
    expect((await c.repo.accessible(id, c.principal)).assignedAgentId).toBe(
      a.membershipId,
    );
    await socketCall(backup, "availability:set", {
      status: "ONLINE",
      maxConcurrent: 1,
    });
    await socketCall(two, "availability:set", {
      status: "OFFLINE",
      maxConcurrent: 1,
    });
    expect((await c.repo.accessible(id, c.principal)).assignedAgentId).toBe(
      b.membershipId,
    );
    await getPrisma().membership.delete({ where: { id: b.membershipId } });
    await c.repo.reconcile();
    expect((await c.repo.accessible(id, c.principal)).status).toBe(
      "WAITING_HUMAN",
    );
    expect(
      await getPrisma().message.count({
        where: { organizationId: a.organizationId, conversationId: id },
      }),
    ).toBeGreaterThan(2);
  });
  it("cancels stale AI publication when a human handoff wins the race", async () => {
    const a = await account();
    const c = await customer(a);
    const repo = new ChatRepository(a.organizationId);
    const turn = await repo.begin({ customerId: c.claims.customerId });
    await c.repo.handoff(c.claims.customerId, turn.id);
    await expect(
      repo.finish(turn, {
        question: "Old question",
        answer: "Old AI answer",
        sources: [],
        provider: "fixture",
        model: "fixture",
        latencyMs: 1,
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      await getPrisma().message.count({
        where: {
          organizationId: a.organizationId,
          conversationId: turn.id,
          role: "AI",
        },
      }),
    ).toBe(0);
    await expect(
      getPrisma().conversation.create({
        data: {
          organizationId: a.organizationId,
          customerId: c.claims.customerId,
          createdById: a.userId,
        },
      }),
    ).rejects.toThrow();
  });
  it("requests handoff automatically for low confidence or two failed answers", async () => {
    const a = await account();
    const c = await customer(a);
    const events = await Array.fromAsync(
      await prepareWidgetChat(
        c.token,
        { question: "Unknown astronomy" },
        new AbortController().signal,
      ),
    );
    const meta = events.find((e) => e.type === "meta");
    if (meta?.type !== "meta") throw new Error("No conversation");
    expect(
      (await c.repo.accessible(meta.conversationId, c.principal)).status,
    ).toBe("WAITING_HUMAN");
    const turn = await new ChatRepository(a.organizationId).begin({
      customerId: c.claims.customerId,
    });
    await new ChatRepository(a.organizationId).release(turn);
    await c.repo.failure(c.claims.customerId, turn.id);
    await c.repo.failure(c.claims.customerId, turn.id);
    expect((await c.repo.accessible(turn.id, c.principal)).handoffReason).toBe(
      "repeated_failed_answers",
    );
  });
});
