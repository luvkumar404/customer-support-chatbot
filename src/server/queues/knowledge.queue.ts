import { Queue } from "bullmq";
import { getEnv } from "@/lib/env";
import { getKnowledgeEnv } from "@/lib/knowledge-env";
import type { KnowledgeJob } from "@/types/knowledge";
import { logger } from "@/lib/logger";

export const KNOWLEDGE_QUEUE = "knowledge-ingestion";
export function queueConnection(blocking = false) {
  const url = new URL(getEnv().REDIS_URL);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: Number(url.pathname.slice(1) || 0),
    ...(url.protocol === "rediss:" ? { tls: {} } : {}),
    connectTimeout: 5000,
    maxRetriesPerRequest: blocking ? null : 1,
    enableOfflineQueue: blocking,
  };
}
let queue: Queue<KnowledgeJob> | undefined;
export function getKnowledgeQueue() {
  if (!queue) {
    queue = new Queue<KnowledgeJob>(KNOWLEDGE_QUEUE, {
      connection: queueConnection(),
      prefix: getKnowledgeEnv().QUEUE_PREFIX,
      defaultJobOptions: {
        attempts: 4,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: { age: 86400, count: 1000 },
        removeOnFail: { age: 7 * 86400, count: 5000 },
      },
    });
    queue.on("error", () =>
      logger.warn(
        { dependency: "knowledge-queue" },
        "Knowledge queue connection failed",
      ),
    );
  }
  return queue;
}
export async function enqueueKnowledge(job: KnowledgeJob) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      getKnowledgeQueue().add(job.action, job, {
        jobId: `${job.sourceId}-${job.generation}`,
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Queue dispatch timed out")),
          3000,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
