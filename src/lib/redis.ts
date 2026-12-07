import Redis from "ioredis";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/logger";

const globalRedis = globalThis as unknown as { redis?: Redis };

export function getRedis() {
  if (!globalRedis.redis) {
    globalRedis.redis = new Redis(getEnv().REDIS_URL, {
      lazyConnect: true,
      connectTimeout: 2000,
      commandTimeout: 2000,
      maxRetriesPerRequest: 0,
      retryStrategy: () => null,
    });
    globalRedis.redis.on("error", () =>
      logger.warn({ dependency: "redis" }, "Redis connection failed"),
    );
  }
  return globalRedis.redis;
}
