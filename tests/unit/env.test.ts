import { describe, expect, it } from "vitest";
import { envSchema } from "@/lib/env";

describe("environment validation", () => {
  it("accepts supported database and Redis URLs with defaults", () => {
    const env = envSchema.parse({
      DATABASE_URL: "postgresql://support:secret@localhost:5432/support",
      REDIS_URL: "redis://localhost:6379",
    });
    expect(env.NODE_ENV).toBe("development");
    expect(env.LOG_LEVEL).toBe("info");
  });
  it.each([
    {},
    {
      DATABASE_URL: "https://example.com",
      REDIS_URL: "redis://localhost:6379",
    },
    {
      DATABASE_URL: "postgresql://localhost/support",
      REDIS_URL: "https://example.com",
    },
    {
      DATABASE_URL: "postgresql://localhost/support",
      REDIS_URL: "redis://localhost:6379",
      LOG_LEVEL: "everything",
    },
  ])("rejects missing or unsupported configuration", (input) => {
    expect(envSchema.safeParse(input).success).toBe(false);
  });
});
