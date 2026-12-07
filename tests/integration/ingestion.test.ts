import { randomUUID, createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getPrisma } from "@/lib/prisma";
import { identityRepository } from "@/server/repositories/identity.repository";
import { registerAccount } from "@/server/services/auth.service";
import {
  createUpload,
  completeUpload,
  createTextSource,
  reprocessSource,
  deleteSource,
  listKnowledgeSources,
} from "@/server/services/knowledge.service";
import { KnowledgeRepository } from "@/server/repositories/knowledge.repository";
import {
  createKnowledgeWorker,
  dispatchKnowledgeJobs,
} from "@/server/workers/knowledge.worker";
import { getKnowledgeQueue } from "@/server/queues/knowledge.queue";
import { getStorage } from "@/server/providers/storage/s3";
import { chunkText } from "@/server/rag/chunking";
import { OpenAIEmbeddings } from "@/server/providers/embeddings/openai";
import { samplePdf, sampleDocx } from "../helpers/documents";
import { startEmbeddingFixture } from "../helpers/embedding-fixture.mjs";
import type { Actor } from "@/types/auth";
import type { KnowledgeJob } from "@/types/knowledge";

const run = randomUUID();
const accounts: { userId: string; organizationId: string }[] = [];
let a: Actor;
let b: Actor;
let fixture: Awaited<ReturnType<typeof startEmbeddingFixture>>;
let worker: ReturnType<typeof createKnowledgeWorker>;
async function owner(name: string) {
  const result = await registerAccount({
    email: `${name}-${run}@example.test`,
    name: "Ingestion Test",
    password: "integration test password 2026",
    organizationName: name,
  });
  accounts.push(result);
  const member = await identityRepository.membership(
    result.userId,
    result.organizationId,
  );
  return { ...result, membershipId: member!.id, role: "OWNER" as const };
}
async function waitFor(id: string, status: string) {
  await expect
    .poll(
      async () =>
        (await new KnowledgeRepository(a.organizationId).find(id))?.status,
      { timeout: 45000, interval: 200 },
    )
    .toBe(status);
  return (await new KnowledgeRepository(a.organizationId).find(id))!;
}
async function upload(fileName: string, buffer: Buffer) {
  const result = await createUpload(a, {
    title: fileName,
    fileName,
    byteSize: buffer.byteLength,
    checksum: createHash("sha256").update(buffer).digest("base64"),
  });
  const response = await fetch(result.upload.url, {
    method: "PUT",
    headers: result.upload.headers,
    body: new Uint8Array(buffer),
  });
  expect(
    response.ok,
    `Storage response ${response.status}: ${await response.text()}`,
  ).toBe(true);
  await completeUpload(a, result.source.id);
  return result.source.id;
}

beforeAll(async () => {
  fixture = await startEmbeddingFixture();
  vi.stubEnv("OPENAI_API_KEY", "test-only-embedding-fixture-key");
  vi.stubEnv("OPENAI_BASE_URL", fixture.url);
  vi.stubEnv("QUEUE_PREFIX", `test-ingestion-${run}`);
  a = await owner("ingestion-a");
  b = await owner("ingestion-b");
  worker = createKnowledgeWorker();
  await worker.waitUntilReady();
}, 30000);

afterAll(async () => {
  if (worker) await worker.close();
  const storage = getStorage();
  const db = getPrisma();
  const sources = await db.knowledgeSource.findMany({
    where: {
      organizationId: { in: accounts.map((account) => account.organizationId) },
    },
  });
  for (const source of sources) {
    await storage.delete(source.s3Key);
    if (source.uploadKey) await storage.delete(source.uploadKey);
  }
  await db.organization.deleteMany({
    where: { id: { in: accounts.map((account) => account.organizationId) } },
  });
  await db.user.deleteMany({
    where: { id: { in: accounts.map((account) => account.userId) } },
  });
  await getKnowledgeQueue().obliterate({ force: true });
  await getKnowledgeQueue().close();
  storage.close();
  await db.$disconnect();
  if (fixture) await fixture.close();
  vi.unstubAllEnvs();
}, 30000);

describe("real S3, Redis jobs, and pgvector ingestion", () => {
  it("uploads a PDF and publishes nonempty 1536-dimensional vectors", async () => {
    const id = await upload("returns.pdf", samplePdf());
    const source = await waitFor(id, "READY");
    expect(source.chunkCount).toBeGreaterThan(0);
    const rows = await getPrisma().$queryRaw<
      { dimension: number; content: string }[]
    >`SELECT vector_dims("embedding") AS dimension, "content" FROM "Chunk" WHERE "organizationId" = ${a.organizationId} AND "sourceId" = ${id}`;
    expect(rows.length).toBe(source.chunkCount);
    expect(rows.every((row) => row.dimension === 1536)).toBe(true);
    expect(rows[0].content).toContain("Returns are accepted within 30 days");
  });
  it("ingests DOCX, Markdown, and pasted text", async () => {
    const docx = await upload("support.docx", sampleDocx());
    const md = await upload(
      "shipping.md",
      Buffer.from("# Shipping\n\nOrders arrive in three working days."),
    );
    const text = await createTextSource(a, {
      title: "Warranty",
      text: "All devices include a one-year warranty.",
    });
    for (const id of [docx, md, text.id])
      expect((await waitFor(id, "READY")).chunkCount).toBeGreaterThan(0);
  });
  it("enforces signed upload size and key constraints", async () => {
    const result = await createUpload(a, {
      title: "Size cap",
      fileName: "size.txt",
      byteSize: 5,
      checksum: createHash("sha256").update("12345").digest("base64"),
    });
    const signed = new URL(result.upload.url).searchParams.get(
      "X-Amz-SignedHeaders",
    );
    expect(signed).toContain("content-length");
    expect(signed).toContain("x-amz-checksum-sha256");
    expect(
      (
        await fetch(result.upload.url, {
          method: "PUT",
          headers: result.upload.headers,
          body: "this is much larger than five bytes",
        })
      ).ok,
    ).toBe(false);
    expect(
      (
        await fetch(result.upload.url, {
          method: "PUT",
          headers: result.upload.headers,
          body: "12346",
        })
      ).ok,
    ).toBe(false);
    const foreignUrl = new URL(result.upload.url);
    foreignUrl.pathname = `/${process.env.S3_BUCKET}/knowledge/${b.organizationId}/forged`;
    expect(
      (
        await fetch(foreignUrl, {
          method: "PUT",
          headers: result.upload.headers,
          body: "12345",
        })
      ).ok,
    ).toBe(false);
    await expect(completeUpload(a, result.source.id)).rejects.toMatchObject({
      status: 409,
    });
  });
  it("isolates sources and refuses agent access, foreign completion, retry, and deletion", async () => {
    const source = await createTextSource(a, {
      title: "Tenant private",
      text: "Private support policy.",
    });
    await waitFor(source.id, "READY");
    expect(
      (await listKnowledgeSources(b)).sources.some(
        (row) => row.id === source.id,
      ),
    ).toBe(false);
    expect(
      await new KnowledgeRepository(b.organizationId).find(source.id),
    ).toBeNull();
    await expect(completeUpload(b, source.id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(reprocessSource(b, source.id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(deleteSource(b, source.id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      listKnowledgeSources({ ...a, role: "AGENT" }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      createTextSource(
        { ...a, role: "AGENT" },
        { title: "Denied", text: "Denied" },
      ),
    ).rejects.toMatchObject({ status: 403 });
  });
  it("retries a temporary provider failure automatically", async () => {
    const source = await createTextSource(a, {
      title: "Retry once",
      text: `TEST_PROVIDER_TRANSIENT_ONCE ${run} Our returns policy.`,
    });
    expect((await waitFor(source.id, "READY")).attempts).toBe(2);
  });
  it("surfaces terminal failure and permits a manual reprocess", async () => {
    const source = await createTextSource(a, {
      title: "Provider down",
      text: "TEST_PROVIDER_ALWAYS_FAIL",
    });
    const failed = await waitFor(source.id, "FAILED");
    expect(failed.attempts).toBe(4);
    expect(failed.error).not.toContain("private test content");
    // Restore the stored fixture to simulate repairing the original source.
    const updated = Buffer.from("The provider is available again.");
    await getStorage().write(failed.s3Key, updated, "text/plain");
    await getPrisma().knowledgeSource.update({
      where: {
        id_organizationId: { id: source.id, organizationId: a.organizationId },
      },
      data: { byteSize: updated.byteLength },
    });
    await reprocessSource(a, source.id);
    expect((await waitFor(source.id, "READY")).attempts).toBe(1);
  });
  it("fails malformed PDFs without wasting provider retries", async () => {
    const id = await upload("broken.pdf", Buffer.from("not a real PDF"));
    const source = await waitFor(id, "FAILED");
    expect(source.attempts).toBe(1);
    expect(source.error).toContain("not a valid PDF");
  });
  it("publishes each generation atomically and rejects stale or duplicate results", async () => {
    const source = await createTextSource(a, {
      title: "Generation guard",
      text: "The current refund policy.",
    });
    const ready = await waitFor(source.id, "READY");
    const old: KnowledgeJob = {
      organizationId: a.organizationId,
      sourceId: source.id,
      generation: ready.generation,
      action: "ingest",
    };
    const chunks = chunkText("An old result must never overwrite this source.");
    const vectors = await new OpenAIEmbeddings().embed(
      chunks.map((chunk) => chunk.content),
    );
    const repo = new KnowledgeRepository(a.organizationId);
    expect(await repo.publish(old, chunks, vectors, "test-model")).toBe(false);
    await repo.retry(source.id);
    expect(await repo.publish(old, chunks, vectors, "test-model")).toBe(false);
    await dispatchKnowledgeJobs();
    await waitFor(source.id, "READY");
    const deleting = await repo.requestDelete(source.id);
    const stale = { ...old, generation: deleting.generation - 1 };
    expect(await repo.publish(stale, chunks, vectors, "test-model")).toBe(
      false,
    );
    expect(
      await getPrisma().chunk.count({
        where: { organizationId: a.organizationId, sourceId: source.id },
      }),
    ).toBe(0);
    await dispatchKnowledgeJobs();
    await expect
      .poll(() => repo.find(source.id), { timeout: 15000 })
      .toBeNull();
    await expect(getStorage().read(ready.s3Key, 10000)).rejects.toMatchObject({
      code: "MISSING_DOCUMENT",
    });
  });
});
