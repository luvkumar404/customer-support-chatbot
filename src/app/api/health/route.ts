import { randomUUID } from "node:crypto";
import { getRedis } from "@/lib/redis";
import { logger } from "@/lib/logger";
import { checkDatabase } from "@/server/repositories/health.repository";
import { getHealth } from "@/server/services/health.service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const requestId = randomUUID();
  const health = await getHealth({
    database: checkDatabase,
    redis: async () => {
      const redis = getRedis();
      if (redis.status === "end") await redis.connect();
      if ((await redis.ping()) !== "PONG") throw new Error("Redis ping failed");
    },
  });
  if (health.status !== "ok")
    logger.warn({ requestId, checks: health.checks }, "Health check failed");
  return Response.json(health, {
    status: health.status === "ok" ? 200 : 503,
    headers: { "Cache-Control": "no-store", "X-Request-Id": requestId },
  });
}
