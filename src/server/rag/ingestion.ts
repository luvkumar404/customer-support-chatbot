import { KnowledgeRepository } from "@/server/repositories/knowledge.repository";
import type { ObjectStorage } from "@/server/providers/storage/s3";
import type { EmbeddingProvider } from "@/server/providers/embeddings/openai";
import { extractText } from "@/server/rag/extraction";
import { embedDocument } from "@/server/rag/embeddings";
import { getKnowledgeEnv } from "@/lib/knowledge-env";
import { IngestionError } from "@/server/rag/errors";
import type { KnowledgeJob } from "@/types/knowledge";

export async function ingestSource(
  job: KnowledgeJob,
  dependencies: { storage: ObjectStorage; embeddings: EmbeddingProvider },
) {
  const repository = new KnowledgeRepository(job.organizationId);
  const source = await repository.claim(job);
  if (!source || source.generation !== job.generation) return;
  if (job.action === "delete") {
    await dependencies.storage.delete(source.s3Key);
    if (source.uploadKey) await dependencies.storage.delete(source.uploadKey);
    await repository.finishDelete(job);
    return;
  }
  const body = await dependencies.storage.read(
    source.s3Key,
    getKnowledgeEnv().MAX_UPLOAD_MB * 1024 * 1024,
  );
  if (body.byteLength !== source.byteSize)
    throw new IngestionError(
      "SIZE_MISMATCH",
      "The stored document changed. Delete this source and upload it again.",
    );
  const text = await extractText(body, source.format);
  const result = await embedDocument(text, dependencies.embeddings);
  await repository.publish(job, result.chunks, result.embeddings, result.model);
}
