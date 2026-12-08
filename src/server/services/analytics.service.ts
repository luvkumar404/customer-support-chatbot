import { authorize } from "@/lib/authorization";
import { getRedis } from "@/lib/redis";
import { AnalyticsRepository } from "@/server/repositories/analytics.repository";
import { analyticsRangeSchema, type AnalyticsRange } from "@/schemas/analytics";
import type { Actor } from "@/types/auth";
import type { AnalyticsPayload, AnalyticsResult } from "@/types/analytics";

export async function analyticsReport(
  actor: Actor,
  input: AnalyticsRange,
): Promise<AnalyticsResult> {
  authorize(actor, "analytics:read", { organizationId: actor.organizationId });
  const range = analyticsRangeSchema.parse(input);
  const report = await new AnalyticsRepository(actor.organizationId).report(
    range,
  );
  if (!report.generatedAt || !report.payload)
    return { status: "pending", generatedAt: null, payload: null };
  const key = `analytics:${actor.organizationId}:${report.id}:${report.generatedAt.getTime()}`;
  let payload = report.payload as unknown as AnalyticsPayload;
  try {
    const redis = getRedis();
    if (redis.status === "end") await redis.connect();
    const cached = await redis.get(key);
    if (cached) payload = JSON.parse(cached);
    else await redis.set(key, JSON.stringify(payload), "EX", 30);
  } catch {
    /* Persisted reports remain available during cache outages. */
  }
  return {
    status: report.requestedAt > report.generatedAt ? "pending" : "ready",
    generatedAt: report.generatedAt.toISOString(),
    payload,
  };
}
