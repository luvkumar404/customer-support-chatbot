import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getEnv } from "@/lib/env";

const globalDb = globalThis as unknown as { prisma?: PrismaClient };

export function getPrisma() {
  if (!globalDb.prisma) {
    const adapter = new PrismaPg({
      connectionString: getEnv().DATABASE_URL,
      connectionTimeoutMillis: 5000,
      max: getEnv().DB_POOL_MAX,
      idleTimeoutMillis: 30000,
      query_timeout: 10000,
    });
    globalDb.prisma = new PrismaClient({ adapter, log: [] });
  }
  return globalDb.prisma;
}
