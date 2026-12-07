import { UnrecoverableError, Worker } from "bullmq";
import { jobSchema } from "@/schemas/knowledge";
import { getKnowledgeEnv } from "@/lib/knowledge-env";
import { logger } from "@/lib/logger";
import {
  KNOWLEDGE_QUEUE,
  queueConnection,
  enqueueKnowledge,
} from "@/server/queues/knowledge.queue";
import {
  ingestionDispatchRepository,
  KnowledgeRepository,
} from "@/server/repositories/knowledge.repository";
import { getStorage, type ObjectStorage } from "@/server/providers/storage/s3";
import {
  OpenAIEmbeddings,
  type EmbeddingProvider,
} from "@/server/providers/embeddings/openai";
import { ingestSource } from "@/server/rag/ingestion";
import { safeIngestionError } from "@/server/rag/errors";
import type { KnowledgeJob } from "@/types/knowledge";

export function createKnowledgeWorker(
  dependencies: { storage: ObjectStorage; embeddings: EmbeddingProvider } = {
    storage: getStorage(),
    embeddings: new OpenAIEmbeddings(),
  },
) {
  const worker = new Worker<KnowledgeJob>(
    KNOWLEDGE_QUEUE,
    async (job) => {
      const parsed = jobSchema.safeParse(job.data);
      if (!parsed.success)
        throw new UnrecoverableError("Invalid ingestion job.");
      const data = parsed.data;
      try {
        await ingestSource(data, dependencies);
      } catch (error) {
        const safe = safeIngestionError(error);
        const terminal =
          !safe.retryable || job.attemptsMade + 1 >= (job.opts.attempts ?? 4);
        try {
          await new KnowledgeRepository(data.organizationId).fail(
            data,
            safe.message,
            terminal,
          );
        } catch {
          logger.error(
            { sourceId: data.sourceId },
            "Could not record ingestion failure",
          );
        }
        logger.warn(
          {
            sourceId: data.sourceId,
            organizationId: data.organizationId,
            attempt: job.attemptsMade + 1,
            code: safe.code,
            terminal,
          },
          "Knowledge processing failed",
        );
        if (!safe.retryable) throw new UnrecoverableError(safe.message);
        throw new Error(safe.message);
      }
    },
    {
      connection: queueConnection(true),
      prefix: getKnowledgeEnv().QUEUE_PREFIX,
      concurrency: getKnowledgeEnv().WORKER_CONCURRENCY,
      maxStalledCount: 2,
      lockDuration: 120000,
    },
  );
  worker.on("error", () =>
    logger.error(
      { dependency: "knowledge-worker" },
      "Worker connection failed",
    ),
  );
  worker.on("failed", (job) => {
    if (!job) return;
    void (async () => {
      const parsed = jobSchema.safeParse(job.data);
      if (parsed.success && (await job.getState()) === "failed")
        await new KnowledgeRepository(parsed.data.organizationId).fail(
          parsed.data,
          "Processing stopped unexpectedly after its retry limit. Please retry this source.",
          true,
        );
    })().catch(() =>
      logger.error(
        { dependency: "knowledge-worker" },
        "Could not record terminal job failure",
      ),
    );
  });
  return worker;
}

export async function dispatchKnowledgeJobs() {
  await ingestionDispatchRepository.expireAbandoned();
  const sources = await ingestionDispatchRepository.pending();
  for (const source of sources) {
    const job: KnowledgeJob = {
      organizationId: source.organizationId,
      sourceId: source.id,
      generation: source.generation,
      action: source.deletedAt ? "delete" : "ingest",
    };
    await enqueueKnowledge(job);
    await new KnowledgeRepository(source.organizationId).dispatched(job);
  }
}
