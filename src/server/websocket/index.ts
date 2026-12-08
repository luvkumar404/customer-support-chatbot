import "dotenv/config";
import { createLiveServer } from "@/server/websocket/server";
import { logger } from "@/lib/logger";
import { getPrisma } from "@/lib/prisma";
import { getRedis } from "@/lib/redis";
const server = await createLiveServer();
logger.info({ port: server.port }, "Realtime server started");
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  const timer = setTimeout(() => process.exit(1), 15000);
  timer.unref();
  await server.close();
  getRedis().disconnect();
  await getPrisma().$disconnect();
  clearTimeout(timer);
}
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
