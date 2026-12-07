import "dotenv/config";
import { randomUUID } from "node:crypto";
import { createHash } from "node:crypto";
import { getKnowledgeEnv } from "@/lib/knowledge-env";
import { getPrisma } from "@/lib/prisma";
import { registerAccount } from "@/server/services/auth.service";
import { identityRepository } from "@/server/repositories/identity.repository";
import {
  createUpload,
  completeUpload,
} from "@/server/services/knowledge.service";
import { KnowledgeRepository } from "@/server/repositories/knowledge.repository";
import { getKnowledgeQueue } from "@/server/queues/knowledge.queue";
import { getStorage } from "@/server/providers/storage/s3";
import { samplePdf } from "../helpers/documents";

// Explicit opt-in command. This sends one synthetic policy document to the configured live provider.
const expectUnconfigured = process.argv.includes("--expect-unconfigured");
if (!getKnowledgeEnv().OPENAI_API_KEY && !expectUnconfigured)
  throw new Error(
    "Set OPENAI_API_KEY in .env and restart the worker before running live verification.",
  );
const db = getPrisma();
const account = await registerAccount({
  name: "Temporary Verification",
  email: `verify-${randomUUID()}@example.test`,
  password: randomUUID() + "passphrase",
  organizationName: "Temporary ingestion verification",
});
try {
  const member = await identityRepository.membership(
    account.userId,
    account.organizationId,
  );
  const actor = {
    ...account,
    membershipId: member!.id,
    role: "OWNER" as const,
  };
  const pdf = samplePdf();
  const upload = await createUpload(actor, {
    title: "Temporary PDF verification",
    fileName: "policy.pdf",
    byteSize: pdf.byteLength,
    checksum: createHash("sha256").update(pdf).digest("base64"),
  });
  const response = await fetch(upload.upload.url, {
    method: "PUT",
    headers: upload.upload.headers,
    body: new Uint8Array(pdf),
  });
  if (!response.ok) throw new Error("Verification upload failed.");
  await completeUpload(actor, upload.source.id);
  const repo = new KnowledgeRepository(account.organizationId);
  const deadline = Date.now() + 120000;
  while (true) {
    const source = await repo.find(upload.source.id);
    if (
      expectUnconfigured &&
      source?.status === "FAILED" &&
      source.error?.startsWith("Embeddings are not configured.")
    ) {
      process.stdout.write(
        "Container upload, PDF extraction, and chunking passed. Live embeddings require OPENAI_API_KEY.\n",
      );
      break;
    }
    if (source?.status === "FAILED")
      throw new Error(source.error ?? "Live ingestion failed.");
    if (source?.status === "READY") {
      const rows = await db.$queryRaw<
        { dimensions: number; content: string }[]
      >`SELECT vector_dims("embedding") AS dimensions, "content" FROM "Chunk" WHERE "organizationId" = ${account.organizationId} AND "sourceId" = ${source.id}`;
      if (
        !rows.length ||
        rows.some((row) => row.dimensions !== 1536) ||
        !rows.some((row) => row.content.includes("30 days"))
      )
        throw new Error("Live ingestion produced unexpected chunks.");
      process.stdout.write(
        `Live PDF ingestion passed: READY, ${rows.length} passages, 1536 dimensions, ${source.embeddingModel}.\n`,
      );
      break;
    }
    if (Date.now() > deadline)
      throw new Error(
        "Live ingestion timed out. Check that the configured worker is running.",
      );
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.message : "Live ingestion verification failed."}\n`,
  );
  process.exitCode = 1;
} finally {
  const repo = new KnowledgeRepository(account.organizationId);
  const sources = await repo.list();
  for (const source of sources) {
    await repo.requestDelete(source.id);
    await getStorage().delete(source.s3Key);
    if (source.uploadKey) await getStorage().delete(source.uploadKey);
  }
  await db.organization.deleteMany({ where: { id: account.organizationId } });
  await db.user.deleteMany({ where: { id: account.userId } });
  await getKnowledgeQueue().close();
  getStorage().close();
  await db.$disconnect();
}
