import { describe, expect, it } from "vitest";
import { z } from "zod";
import { api, assertSameOrigin, readJson } from "@/lib/api";
import { AppError } from "@/lib/errors";

describe("API boundaries", () => {
  it("rejects cross-origin and origin-less mutations", () => {
    process.env.AUTH_SECRET = "unit-test-secret-for-authentication-123456";
    process.env.AUTH_URL = "http://localhost:3000";
    expect(() =>
      assertSameOrigin(
        new Request("http://localhost:3000/api/agents", {
          headers: { origin: "https://attacker.example" },
        }),
      ),
    ).toThrow();
    expect(() =>
      assertSameOrigin(new Request("http://localhost:3000/api/agents")),
    ).toThrow();
    expect(() =>
      assertSameOrigin(
        new Request("https://unconfigured.example/api/agents", {
          headers: { origin: "https://unconfigured.example" },
        }),
      ),
    ).toThrow();
    expect(() =>
      assertSameOrigin(
        new Request("http://internal:3000/api/agents", {
          headers: { origin: "http://localhost:3000" },
        }),
      ),
    ).not.toThrow();
  });
  it("caps JSON bodies before parsing", async () => {
    const request = new Request("http://localhost:3000", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "x".repeat(17000) }),
    });
    await expect(
      readJson(request, z.object({ text: z.string() })),
    ).rejects.toMatchObject({ status: 413 });
  });
  it("returns private, uncached role failures", async () => {
    const response = await api(async () => {
      throw new AppError(403, "Forbidden");
    });
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-request-id")).toBeTruthy();
  });
});
