import { describe, expect, it } from "vitest";
import { getHealth } from "@/server/services/health.service";

const up = async () => undefined;
const down = async () => {
  throw new Error("Sensitive connection details must not appear in output");
};

describe("dependency health", () => {
  it("reports healthy only when both dependencies pass", async () => {
    expect(await getHealth({ database: up, redis: up })).toMatchObject({
      status: "ok",
      checks: { database: "up", redis: "up" },
    });
  });
  it.each([
    { database: down, redis: up },
    { database: up, redis: down },
    { database: down, redis: down },
  ])("reports degraded without exposing connection errors", async (probes) => {
    const result = await getHealth(probes);
    expect(result.status).toBe("degraded");
    expect(JSON.stringify(result)).not.toContain("Sensitive");
  });
});
