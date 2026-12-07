import { randomUUID } from "node:crypto";
import { authorize } from "@/lib/authorization";
import { AppError } from "@/lib/errors";
import { getKnowledgeEnv } from "@/lib/knowledge-env";
import { logger } from "@/lib/logger";
import {
  uploadSchema,
  textSourceSchema,
  fileFormat,
  formatMime,
} from "@/schemas/knowledge";
import { KnowledgeRepository } from "@/server/repositories/knowledge.repository";
import { getStorage } from "@/server/providers/storage/s3";
import { enqueueKnowledge } from "@/server/queues/knowledge.queue";
import { IngestionError } from "@/server/rag/errors";
import type { Actor } from "@/types/auth";
import type { KnowledgeSourceView } from "@/types/knowledge";

type Source = NonNullable<Awaited<ReturnType<KnowledgeRepository["find"]>>>;
export function sourceView(source: Source): KnowledgeSourceView {
  return {
    id: source.id,
    title: source.title,
    type: source.type,
    fileName: source.fileName,
    format: source.format,
    byteSize: source.byteSize,
    status: source.status,
    attempts: source.attempts,
    error: source.error,
    chunkCount: source.chunkCount,
    tokenCount: source.tokenCount,
    uploaded: !!source.uploadCompletedAt,
    deleting: !!source.deletedAt,
    updatedAt: source.updatedAt.toISOString(),
  };
}
function repository(actor: Actor) {
  authorize(actor, "knowledge:manage", {
    organizationId: actor.organizationId,
  });
  return new KnowledgeRepository(actor.organizationId);
}
async function queue(source: Source) {
  try {
    await enqueueKnowledge({
      organizationId: source.organizationId,
      sourceId: source.id,
      generation: source.generation,
      action: source.deletedAt ? "delete" : "ingest",
    });
  } catch {
    logger.warn(
      { sourceId: source.id },
      "Queue unavailable; worker outbox will dispatch this source",
    );
  }
}
export async function listKnowledgeSources(actor: Actor) {
  const sources = await repository(actor).list();
  const env = getKnowledgeEnv();
  return {
    sources: sources.map(sourceView),
    maxUploadBytes: env.MAX_UPLOAD_MB * 1024 * 1024,
    embeddingsConfigured: !!env.OPENAI_API_KEY,
  };
}
export async function createUpload(actor: Actor, input: unknown) {
  const repo = repository(actor);
  const data = uploadSchema.parse(input);
  const maxBytes = getKnowledgeEnv().MAX_UPLOAD_MB * 1024 * 1024;
  if (data.byteSize > maxBytes)
    throw new AppError(
      413,
      `Files must be ${getKnowledgeEnv().MAX_UPLOAD_MB} MB or smaller.`,
    );
  const id = randomUUID();
  const format = fileFormat(data.fileName)!;
  const source = await repo.create({
    id,
    title: data.title,
    fileName: data.fileName,
    byteSize: data.byteSize,
    type: "UPLOAD",
    format,
    mimeType: formatMime[format],
    s3Key: `knowledge/${actor.organizationId}/${id}/content`,
    uploadKey: `uploads/${actor.organizationId}/${id}/${randomUUID()}`,
    uploadExpiresAt: new Date(Date.now() + 300000),
  });
  try {
    return {
      source: sourceView(source),
      upload: await getStorage().presign(
        source.uploadKey!,
        data.byteSize,
        source.mimeType,
        data.checksum,
      ),
    };
  } catch {
    await repo.uploadFailed(id);
    throw new AppError(
      503,
      "Storage is unavailable. Check the storage service and try again.",
    );
  }
}
export async function completeUpload(actor: Actor, id: string) {
  const repo = repository(actor);
  try {
    const source = await repo.completeUpload(id, async (source) => {
      if (!source.uploadKey)
        throw new AppError(409, "This source does not accept a file upload.");
      await getStorage().promote(
        source.uploadKey,
        source.s3Key,
        source.byteSize,
        source.mimeType,
      );
    });
    await queue(source);
    return sourceView(source);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof IngestionError) throw new AppError(409, error.message);
    throw new AppError(
      503,
      "The upload could not be verified. Check storage and try completing the upload again.",
    );
  }
}
export async function createTextSource(actor: Actor, input: unknown) {
  const repo = repository(actor);
  const data = textSourceSchema.parse(input);
  const id = randomUUID();
  const body = Buffer.from(data.text, "utf8");
  const source = await repo.create({
    id,
    title: data.title,
    type: "TEXT",
    format: "TXT",
    mimeType: "text/plain",
    byteSize: body.byteLength,
    s3Key: `knowledge/${actor.organizationId}/${id}/content`,
  });
  try {
    const completed = await repo.completeUpload(source.id, async () => {
      await getStorage().write(source.s3Key, body, "text/plain");
    });
    await queue(completed);
    return sourceView(completed);
  } catch {
    await repo.uploadFailed(id);
    throw new AppError(
      503,
      "The text could not be stored. Delete the failed source and try again.",
    );
  }
}
export async function reprocessSource(actor: Actor, id: string) {
  const source = await repository(actor).retry(id);
  await queue(source);
  return sourceView(source);
}
export async function deleteSource(actor: Actor, id: string) {
  const source = await repository(actor).requestDelete(id);
  await queue(source);
  return sourceView(source);
}
