import { afterEach, describe, expect, it, vi } from "vitest";
import { testDatabaseUrl } from "../helpers/test-database.mjs";
afterEach(() => vi.unstubAllEnvs());
describe("test database isolation", () => {
  it("stays isolated when Playwright re-evaluates configuration in worker processes", () => {
    vi.stubEnv("DATABASE_URL", "postgresql://test:test@localhost:5432/support");
    vi.stubEnv("TEST_DATABASE_URL", "");
    vi.stubEnv("RELAY_TEST_BASE_DATABASE_URL", "");
    delete process.env.RELAY_TEST_BASE_DATABASE_URL;
    const first = testDatabaseUrl();
    process.env.DATABASE_URL = first;
    expect(testDatabaseUrl()).toBe(first);
    expect(new URL(first).pathname).toBe("/support_test");
  });
  it("rejects the same database even with different URL queries or loopback aliases", () => {
    vi.stubEnv(
      "RELAY_TEST_BASE_DATABASE_URL",
      "postgresql://test:test@localhost:5432/support?schema=public",
    );
    vi.stubEnv(
      "TEST_DATABASE_URL",
      "postgresql://test:test@127.0.0.1:5432/support?schema=other",
    );
    expect(() => testDatabaseUrl()).toThrow("application database");
  });
  it("requires an explicit test database for remote servers", () => {
    vi.stubEnv(
      "RELAY_TEST_BASE_DATABASE_URL",
      "postgresql://test:test@database.example:5432/support",
    );
    vi.stubEnv("TEST_DATABASE_URL", "");
    expect(() => testDatabaseUrl()).toThrow("isolated database");
  });
});
