import { createHash, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { getRedis } from "@/lib/redis";
import { getWidgetEnv } from "@/lib/widget-env";
import { AppError } from "@/lib/errors";

export class RateLimitError extends AppError {
  constructor(readonly retryAfter: number) {
    super(429, "Too many requests. Please wait before trying again.");
  }
}
const script = `
local clock = redis.call('TIME')
local now = clock[1] * 1000 + math.floor(clock[2] / 1000)
local window = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
if redis.call('ZCARD', KEYS[1]) >= limit then
  local first = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  return math.max(1, math.ceil((tonumber(first[2]) + window - now) / 1000))
end
redis.call('ZADD', KEYS[1], now, ARGV[3])
redis.call('PEXPIRE', KEYS[1], window)
return 0`;
export function widgetIp(request: Request) {
  if (getWidgetEnv().WIDGET_TRUST_PROXY !== "true") return "direct";
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "";
  return isIP(ip) ? ip : "unknown";
}
export async function consumeWidgetLimit(
  kind: "chat" | "session" | "read",
  identity: string,
) {
  const env = getWidgetEnv();
  const limit =
    kind === "chat"
      ? env.WIDGET_CHAT_LIMIT
      : kind === "session"
        ? env.WIDGET_SESSION_LIMIT
        : env.WIDGET_READ_LIMIT;
  const key = `${env.WIDGET_RATE_PREFIX}:${kind}:${createHash("sha256").update(identity).digest("hex")}`;
  let retry: number;
  try {
    const redis = getRedis();
    if (redis.status === "end") await redis.connect();
    retry = Number(
      await redis.eval(
        script,
        1,
        key,
        env.WIDGET_RATE_WINDOW_SECONDS * 1000,
        limit,
        randomUUID(),
      ),
    );
  } catch {
    throw new AppError(
      503,
      "Support chat is temporarily unavailable. Please try again shortly.",
    );
  }
  if (retry > 0) throw new RateLimitError(retry);
}
