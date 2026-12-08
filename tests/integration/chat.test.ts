import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPrisma } from "@/lib/prisma";
import { KnowledgeRepository } from "@/server/repositories/knowledge.repository";
import { ChatRepository } from "@/server/repositories/chat.repository";
import { retrieve } from "@/server/rag/retrieval";
import {
  getChat,
  getChatSettings,
  prepareChat,
  saveChatSettings,
} from "@/server/services/chat.service";
import { relevanceVector, startChatFixture } from "../helpers/chat-fixture.mjs";
import type { Actor } from "@/types/auth";
import type { ChatEvent } from "@/types/chat";

let fixture: Awaited<ReturnType<typeof startChatFixture>>;
let a: Actor;
let b: Actor;
let refundId: string;
const users: string[] = [];
const orgs: string[] = [];
const signal = () => new AbortController().signal;
async function account(): Promise<Actor> {
  const db = getPrisma();
  const user = await db.user.create({
    data: {
      email: `${randomUUID()}@example.test`,
      name: "Chat fixture",
      passwordHash: "not-a-login-hash",
    },
  });
  users.push(user.id);
  const org = await db.organization.create({
    data: { name: "Chat fixture", slug: randomUUID() },
  });
  orgs.push(org.id);
  const membership = await db.membership.create({
    data: { userId: user.id, organizationId: org.id, role: "OWNER" },
  });
  return {
    userId: user.id,
    organizationId: org.id,
    membershipId: membership.id,
    role: "OWNER",
  };
}
async function source(
  actor: Actor,
  title: string,
  content: string,
  model = "text-embedding-3-small",
) {
  const id = randomUUID();
  await getPrisma().knowledgeSource.create({
    data: {
      id,
      organizationId: actor.organizationId,
      type: "TEXT",
      title,
      format: "TXT",
      mimeType: "text/plain",
      byteSize: content.length,
      s3Key: `test-chat/${id}`,
      generation: 1,
      status: "PROCESSING",
      uploadCompletedAt: new Date(),
    },
  });
  await new KnowledgeRepository(actor.organizationId).publish(
    {
      organizationId: actor.organizationId,
      sourceId: id,
      generation: 1,
      action: "ingest",
    },
    [{ position: 0, content, tokenCount: 10, heading: null }],
    [relevanceVector(content)],
    model,
  );
  return id;
}
async function chat(input: unknown): Promise<ChatEvent[]> {
  return Array.fromAsync(await prepareChat(a, input, signal()));
}
beforeAll(async () => {
  fixture = await startChatFixture();
  vi.stubEnv("OPENAI_API_KEY", "test-only-key");
  vi.stubEnv("OPENAI_BASE_URL", `${fixture.url}/v1`);
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test-only-google-key");
  vi.stubEnv("GOOGLE_GENERATIVE_AI_BASE_URL", `${fixture.url}/v1beta`);
  vi.stubEnv("OPENAI_CHAT_MODEL", "fixture-openai");
  vi.stubEnv("GEMINI_CHAT_MODEL", "fixture-gemini");
  vi.stubEnv("RAG_SIMILARITY_THRESHOLD", "0.4");
  a = await account();
  b = await account();
  refundId = await source(
    a,
    "Refund policy",
    "Refunds are available within 30 days.",
  );
  await source(a, "Shipping guide", "Shipping takes 5 business days.");
  await source(
    b,
    "Foreign refund policy",
    "Refunds include a secret foreign policy.",
  );
  await source(
    a,
    "Incompatible refund embedding",
    "Refunds in the wrong vector space.",
    "text-embedding-3-large",
  );
});
afterAll(async () => {
  await getPrisma().organization.deleteMany({ where: { id: { in: orgs } } });
  await getPrisma().user.deleteMany({ where: { id: { in: users } } });
  await fixture?.close();
  vi.unstubAllEnvs();
  await getPrisma().$disconnect();
});
describe("grounded chat with real pgvector and HTTP provider fixtures", () => {
  it("ranks relevant tenant/model passages and applies the threshold", async () => {
    expect(
      (await retrieve(a.organizationId, "refund policy")).map(
        (s) => s.sourceId,
      ),
    ).toEqual([refundId]);
    expect(await retrieve(a.organizationId, "astronomy")).toEqual([]);
  });
  it("streams a cited answer and atomically stores history and usage", async () => {
    const events = await chat({ question: "What is the refund policy?" });
    expect(events.filter((e) => e.type === "delta").length).toBeGreaterThan(1);
    const meta = events.find((e) => e.type === "meta")!;
    expect(meta.type).toBe("meta");
    if (meta.type !== "meta") return;
    const done = events.at(-1);
    expect(done).toMatchObject({
      type: "done",
      provider: "openai",
      sources: [{ sourceId: refundId }],
    });
    const history = await getChat(a, meta.conversationId);
    expect(history.messages.map((m) => m.role)).toEqual(["CUSTOMER", "AI"]);
    expect(history.messages[1].content).toContain("30 days. [1]");
    expect(
      await getPrisma().usageEvent.findFirst({
        where: {
          organizationId: a.organizationId,
          conversationId: meta.conversationId,
        },
      }),
    ).toMatchObject({ provider: "openai", tokensIn: 20, tokensOut: 10 });
    await chat({
      question: "Can you repeat that?",
      conversationId: meta.conversationId,
    });
    const request = fixture.requests
      .filter((r) => r.url === "/v1/chat/completions")
      .at(-1)!;
    expect(
      request.input.messages.some(
        (m: { role: string; content: string }) =>
          m.role === "assistant" && m.content.includes("30 days"),
      ),
    ).toBe(true);
    expect((await getChat(a, meta.conversationId)).messages).toHaveLength(4);
    await expect(getChat(b, meta.conversationId)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      prepareChat(
        b,
        { question: "refund", conversationId: meta.conversationId },
        signal(),
      ),
    ).rejects.toMatchObject({ status: 404 });
  });
  it("falls back from OpenAI 503 to a real Gemini SDK stream", async () => {
    vi.stubEnv("OPENAI_CHAT_MODEL", "fixture-primary-down");
    const events = await chat({ question: "refund" });
    expect(events.at(-1)).toMatchObject({ type: "done", provider: "gemini" });
    const meta = events.find((e) => e.type === "meta");
    if (meta?.type === "meta")
      expect(
        await getPrisma().usageEvent.findFirst({
          where: {
            organizationId: a.organizationId,
            conversationId: meta.conversationId,
          },
        }),
      ).toMatchObject({ provider: "gemini", tokensIn: 20, tokensOut: 10 });
    vi.stubEnv("OPENAI_CHAT_MODEL", "fixture-openai");
  });
  it("does not call an LLM below the relevance threshold", async () => {
    const before = fixture.requests.filter(
      (r) => r.url !== "/v1/embeddings",
    ).length;
    const events = await chat({ question: "astronomy" });
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "delta",
        text: expect.stringContaining("I don't know"),
      }),
    );
    expect(events.at(-1)).toMatchObject({
      type: "done",
      provider: "none",
      sources: [],
      handoffSuggested: true,
    });
    expect(
      fixture.requests.filter((r) => r.url !== "/v1/embeddings"),
    ).toHaveLength(before);
  });
  it("isolates settings, preserves other settings, and denies agents", async () => {
    await getPrisma().organization.update({
      where: { id: a.organizationId },
      data: { settings: { brand: "green" } },
    });
    await saveChatSettings(a, { providerOrder: ["gemini", "openai"] });
    expect(await getChatSettings(a)).toEqual({
      providerOrder: ["gemini", "openai"],
    });
    expect(await getChatSettings(b)).toEqual({
      providerOrder: ["openai", "gemini"],
    });
    expect(
      (
        await getPrisma().organization.findUnique({
          where: { id: a.organizationId },
        })
      )?.settings,
    ).toMatchObject({ brand: "green" });
    await expect(
      prepareChat({ ...a, role: "AGENT" }, { question: "refund" }, signal()),
    ).rejects.toMatchObject({ status: 403 });
    await saveChatSettings(a, { providerOrder: ["openai", "gemini"] });
  });
  it("rejects concurrent turns and releases cancelled streams without persisting partial answers", async () => {
    const events = await prepareChat(a, { question: "refund" }, signal());
    const meta = await events.next();
    if (meta.value?.type !== "meta") throw new Error("Missing metadata");
    const id = meta.value.conversationId;
    await expect(
      prepareChat(a, { question: "refund", conversationId: id }, signal()),
    ).rejects.toMatchObject({ status: 409 });
    await events.return(undefined);
    expect((await getChat(a, id)).messages).toHaveLength(0);
    const repo = new ChatRepository(a.organizationId);
    const next = await repo.begin(a.userId, id);
    await repo.release(next);
  });
  it("excludes sources being reprocessed or deleted", async () => {
    await getPrisma().knowledgeSource.update({
      where: { id: refundId },
      data: { status: "PROCESSING" },
    });
    expect(await retrieve(a.organizationId, "refund")).toEqual([]);
    await getPrisma().knowledgeSource.update({
      where: { id: refundId },
      data: { status: "READY", deletedAt: new Date() },
    });
    expect(await retrieve(a.organizationId, "refund")).toEqual([]);
    await getPrisma().knowledgeSource.update({
      where: { id: refundId },
      data: { deletedAt: null },
    });
  });
});
