import "dotenv/config";
import { dispatchAnalyticsReports } from "./analytics.worker";
import { createServer } from "node:http";
import { getKnowledgeEnv } from "@/lib/knowledge-env";
import { getPrisma } from "@/lib/prisma";
import { getRedis } from "@/lib/redis";
import { logger } from "@/lib/logger";
import { checkDatabase } from "@/server/repositories/health.repository";
import { getStorage } from "@/server/providers/storage/s3";
import { getKnowledgeQueue } from "@/server/queues/knowledge.queue";
import {
  createKnowledgeWorker,
  dispatchKnowledgeJobs,
} from "@/server/workers/knowledge.worker";

const env = getKnowledgeEnv();
const worker = createKnowledgeWorker();
let dispatching = false;
let stopping = false;
const dispatch = async () => {
  if (dispatching || stopping) return;
  dispatching = true;
  try {
    await dispatchKnowledgeJobs();
    await dispatchAnalyticsReports();
  } catch {
    logger.warn(
      { dependency: "knowledge-dispatch" },
      "Knowledge outbox will retry dispatch",
    );
  } finally {
    dispatching = false;
  }
};
const timer = setInterval(() => void dispatch(), 5000);
void dispatch();

const server = createServer(async (request, response) => {
  if (request.url !== "/health") {
    response.writeHead(404).end();
    return;
  }
  const checkRedis = async () => {
    const redis = getRedis();
    if (redis.status === "end") await redis.connect();
    await redis.ping();
  };
  const results = await Promise.allSettled([
    checkDatabase(),
    checkRedis(),
    getStorage().health(),
  ]);
  const checks = {
    database: results[0].status === "fulfilled",
    redis: results[1].status === "fulfilled",
    storage: results[2].status === "fulfilled",
  };
  const ok = !stopping && Object.values(checks).every(Boolean);
  response.writeHead(ok ? 200 : 503, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  response.end(
    JSON.stringify({
      status: ok ? "ok" : "degraded",
      checks,
      embeddingsConfigured: !!env.OPENAI_API_KEY,
    }),
  );
});
server.listen(env.WORKER_PORT, "0.0.0.0", () =>
  logger.info({ port: env.WORKER_PORT }, "Knowledge worker started"),
);

async function stop() {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  server.close();
  const deadline = setTimeout(() => process.exit(1), 25000).unref();
  await worker.close();
  while (dispatching) await new Promise((resolve) => setTimeout(resolve, 50));
  await getKnowledgeQueue().close();
  getStorage().close();
  await getPrisma().$disconnect();
  getRedis().disconnect();
  clearTimeout(deadline);
}
process.on("SIGTERM", () => void stop().catch(() => process.exit(1)));
process.on("SIGINT", () => void stop().catch(() => process.exit(1)));
