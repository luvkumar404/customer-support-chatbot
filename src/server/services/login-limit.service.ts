import { createHash } from "node:crypto";
import { getRedis } from "@/lib/redis";

// Account-keyed throttling avoids trusting a spoofable forwarded IP header.
export async function consumeLoginAttempt(email: string) {
  const key = `auth:login:${createHash("sha256").update(email.trim().toLowerCase()).digest("hex")}`;
  const redis = getRedis();
  if (redis.status === "end") await redis.connect();
  const count = await redis.eval(
    "local n = redis.call('INCR', KEYS[1]); if n == 1 then redis.call('EXPIRE', KEYS[1], 900) end; return n",
    1,
    key,
  );
  return Number(count) <= 20;
}
