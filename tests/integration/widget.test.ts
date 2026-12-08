import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPrisma } from "@/lib/prisma";
import { getRedis } from "@/lib/redis";
import { signWidgetToken, verifyWidgetToken } from "@/lib/widget-token";
import { defaultWidgetSettings } from "@/schemas/widget";
import {
  createWidgetSession,
  authenticateWidget,
  publicWidget,
  getWidgetSettings,
  saveWidgetSettings,
  prepareWidgetChat,
  widgetHistory,
} from "@/server/services/widget.service";
import { consumeWidgetLimit } from "@/server/services/widget-limit.service";
import { ChatRepository } from "@/server/repositories/chat.repository";
import { KnowledgeRepository } from "@/server/repositories/knowledge.repository";
import { startChatFixture, relevanceVector } from "../helpers/chat-fixture.mjs";
import type { Actor } from "@/types/auth";
let a: Actor;
let b: Actor;
let keyA: string;
let keyB: string;
let fixture: Awaited<ReturnType<typeof startChatFixture>>;
const orgs: string[] = [];
const users: string[] = [];
const parentOrigin = "https://customer.example";
async function owner(): Promise<Actor> {
  const user = await getPrisma().user.create({
    data: {
      email: `${randomUUID()}@example.test`,
      name: "Widget test",
      passwordHash: "not-a-login-hash",
    },
  });
  users.push(user.id);
  const org = await getPrisma().organization.create({
    data: { name: "Widget test", slug: randomUUID() },
  });
  orgs.push(org.id);
  const member = await getPrisma().membership.create({
    data: { userId: user.id, organizationId: org.id, role: "OWNER" },
  });
  return {
    userId: user.id,
    organizationId: org.id,
    membershipId: member.id,
    role: "OWNER",
  };
}
beforeAll(async () => {
  fixture = await startChatFixture();
  vi.stubEnv("OPENAI_API_KEY", "test-only-key");
  vi.stubEnv("OPENAI_BASE_URL", `${fixture.url}/v1`);
  vi.stubEnv("OPENAI_CHAT_MODEL", "fixture-openai");
  vi.stubEnv("WIDGET_RATE_PREFIX", `widget-test-${randomUUID()}`);
  a = await owner();
  b = await owner();
  keyA = (await getWidgetSettings(a)).key;
  keyB = (await getWidgetSettings(b)).key;
  for (const actor of [a, b])
    await saveWidgetSettings(actor, {
      ...defaultWidgetSettings,
      enabled: true,
      allowedOrigins: [parentOrigin],
    });
});
afterAll(async () => {
  await getPrisma().organization.deleteMany({ where: { id: { in: orgs } } });
  await getPrisma().user.deleteMany({ where: { id: { in: users } } });
  await fixture?.close();
  vi.unstubAllEnvs();
  await getPrisma().$disconnect();
  getRedis().disconnect();
});
describe("public widget sessions, tenancy, and limits", () => {
  it("defaults to disabled and preserves unrelated settings", async () => {
    await getPrisma().organization.update({
      where: { id: a.organizationId },
      data: { settings: { chat: { providerOrder: ["openai"] } } },
    });
    await expect(publicWidget(keyA, parentOrigin)).rejects.toMatchObject({
      status: 403,
    });
    await saveWidgetSettings(a, {
      ...defaultWidgetSettings,
      enabled: true,
      allowedOrigins: [parentOrigin],
    });
    expect(
      (
        await getPrisma().organization.findUnique({
          where: { id: a.organizationId },
        })
      )?.settings,
    ).toMatchObject({ chat: { providerOrder: ["openai"] } });
    await expect(
      saveWidgetSettings({ ...a, role: "AGENT" }, defaultWidgetSettings),
    ).rejects.toMatchObject({ status: 403 });
  });
  it("validates keys and exact origins and resumes only the same customer", async () => {
    await expect(
      createWidgetSession({
        key: keyA,
        parentOrigin: "https://foreign.example",
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      createWidgetSession({ key: randomUUID(), parentOrigin }),
    ).rejects.toMatchObject({ status: 403 });
    const first = await createWidgetSession({ key: keyA, parentOrigin });
    const second = await createWidgetSession({
      key: keyA,
      parentOrigin,
      token: first.token,
    });
    expect(verifyWidgetToken(second.token).customerId).toBe(
      verifyWidgetToken(first.token).customerId,
    );
    await expect(
      createWidgetSession({ key: keyB, parentOrigin, token: first.token }),
    ).rejects.toMatchObject({ status: 401 });
    await expect(authenticateWidget(`${first.token}bad`)).rejects.toMatchObject(
      { status: 401 },
    );
    const forged = signWidgetToken({
      key: keyA,
      organizationId: b.organizationId,
      customerId: verifyWidgetToken(first.token).customerId,
      origin: parentOrigin,
    });
    await expect(authenticateWidget(forged)).rejects.toMatchObject({
      status: 401,
    });
  });
  it("streams answers without exposing reference passages and isolates conversations", async () => {
    const sourceId = randomUUID();
    const content =
      "Refunds are available within 30 days. INTERNAL REFERENCE DETAIL";
    await getPrisma().knowledgeSource.create({
      data: {
        id: sourceId,
        organizationId: a.organizationId,
        type: "TEXT",
        title: "Refund policy",
        format: "TXT",
        mimeType: "text/plain",
        byteSize: content.length,
        s3Key: `widget-test/${sourceId}`,
        generation: 1,
        status: "PROCESSING",
      },
    });
    await new KnowledgeRepository(a.organizationId).publish(
      {
        organizationId: a.organizationId,
        sourceId,
        generation: 1,
        action: "ingest",
      },
      [{ position: 0, content, tokenCount: 20, heading: null }],
      [relevanceVector(content)],
      "text-embedding-3-small",
    );
    const first = await createWidgetSession({ key: keyA, parentOrigin });
    const other = await createWidgetSession({ key: keyA, parentOrigin });
    const foreign = await createWidgetSession({ key: keyB, parentOrigin });
    const events = await Array.fromAsync(
      await prepareWidgetChat(
        first.token,
        { question: "refund" },
        new AbortController().signal,
      ),
    );
    expect(events.at(-1)).toMatchObject({
      type: "done",
      sources: [{ title: "Refund policy", content: "" }],
    });
    expect(JSON.stringify(events)).not.toContain("INTERNAL REFERENCE DETAIL");
    const meta = events.find((e) => e.type === "meta");
    if (meta?.type !== "meta") throw new Error("No metadata");
    const id = meta.conversationId;
    expect((await widgetHistory(first.token, id)).messages).toHaveLength(2);
    expect(JSON.stringify(await widgetHistory(first.token, id))).not.toContain(
      "INTERNAL REFERENCE DETAIL",
    );
    for (const token of [other.token, foreign.token]) {
      await expect(widgetHistory(token, id)).rejects.toMatchObject({
        status: 404,
      });
      await expect(
        prepareWidgetChat(
          token,
          { question: "refund", conversationId: id },
          new AbortController().signal,
        ),
      ).rejects.toMatchObject({ status: 404 });
    }
    await expect(
      new ChatRepository(a.organizationId).history(id, a.userId),
    ).rejects.toMatchObject({ status: 404 });
    const claims = verifyWidgetToken(first.token);
    const admin = await new ChatRepository(a.organizationId).begin(a.userId);
    await new ChatRepository(a.organizationId).release(admin);
    await expect(
      new ChatRepository(a.organizationId).history(admin.id, {
        customerId: claims.customerId,
      }),
    ).rejects.toMatchObject({ status: 404 });
  });
  it("revokes existing sessions immediately when disabled or their origin is removed", async () => {
    const session = await createWidgetSession({ key: keyA, parentOrigin });
    await saveWidgetSettings(a, defaultWidgetSettings);
    await expect(authenticateWidget(session.token)).rejects.toMatchObject({
      status: 403,
    });
    await saveWidgetSettings(a, {
      ...defaultWidgetSettings,
      enabled: true,
      allowedOrigins: ["https://different.example"],
    });
    await expect(authenticateWidget(session.token)).rejects.toMatchObject({
      status: 403,
    });
  });
  it("atomically enforces a sliding window and allows requests after expiry", async () => {
    vi.stubEnv("WIDGET_CHAT_LIMIT", "2");
    vi.stubEnv("WIDGET_RATE_WINDOW_SECONDS", "1");
    const identity = `${randomUUID()}:ip:203.0.113.7`;
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => consumeWidgetLimit("chat", identity)),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(3);
    await consumeWidgetLimit("chat", `${identity}-different-widget`);
    await expect
      .poll(
        async () => {
          try {
            await consumeWidgetLimit("chat", identity);
            return true;
          } catch (error) {
            if (
              error instanceof Error &&
              "status" in error &&
              error.status === 429
            )
              return false;
            throw error;
          }
        },
        { timeout: 5000, interval: 100 },
      )
      .toBe(true);
  });
});
