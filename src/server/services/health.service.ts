export type HealthProbe = () => Promise<unknown>;

export async function getHealth(probes: {
  database: HealthProbe;
  redis: HealthProbe;
}) {
  const results = await Promise.allSettled([probes.database(), probes.redis()]);
  const checks = {
    database: results[0].status === "fulfilled" ? "up" : "down",
    redis: results[1].status === "fulfilled" ? "up" : "down",
  };
  return {
    status:
      checks.database === "up" && checks.redis === "up" ? "ok" : "degraded",
    checks,
    timestamp: new Date().toISOString(),
  };
}
