import { afterEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { analyticsRangeSchema, csatSchema } from "@/schemas/analytics";
import { estimateUsageCost } from "@/lib/usage-cost";
import { openApiDocument } from "@/server/openapi";
afterEach(() => vi.unstubAllEnvs());
describe("analytics contracts", () => {
  it("rejects reversed, impossible, future and excessive date ranges", () => {
    for (const range of [
      { from: "2026-02-30", to: "2026-03-02" },
      { from: "2026-02-02", to: "2026-01-01" },
      { from: "2024-01-01", to: "2026-01-01" },
      { from: "2099-01-01", to: "2099-02-01" },
    ])
      expect(analyticsRangeSchema.safeParse(range).success).toBe(false);
    expect(
      analyticsRangeSchema.parse({ from: "2026-01-01", to: "2026-01-01" }),
    ).toBeTruthy();
    expect(
      csatSchema.safeParse({ conversationId: "c", score: 6 }).success,
    ).toBe(false);
    expect(
      csatSchema.safeParse({ conversationId: "c", score: 2.5 }).success,
    ).toBe(false);
  });
  it("prices completed usage only with known tokens and explicit model prices", () => {
    vi.stubEnv(
      "LLM_PRICING_JSON",
      JSON.stringify({
        "openai:test": { inputPerMillion: 2, outputPerMillion: 8 },
      }),
    );
    expect(estimateUsageCost("openai", "test", 1000, 500)).toBe("0.0060000000");
    expect(estimateUsageCost("openai", "unknown", 1000, 500)).toBeNull();
    expect(estimateUsageCost("openai", "test", undefined, 500)).toBeNull();
    expect(estimateUsageCost("none", "none")).toBe("0");
    vi.stubEnv("LLM_PRICING_JSON", "invalid");
    expect(estimateUsageCost("openai", "test", 1, 1)).toBeNull();
  });
  it("documents every exported API route method, with input constraints and correct security", () => {
    const doc = openApiDocument();
    function walk(dir: string) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (entry.name === "route.ts") {
          const url =
            "/" +
            path
              .replaceAll("\\", "/")
              .replace(/^src\/app\//, "")
              .replace(/\/route.ts$/, "")
              .replace(/\[\.\.\.nextauth\]/, "{path}")
              .replace(/\[([^\]]+)\]/g, "{$1}");
          const source = readFileSync(path, "utf8");
          const methods = [
            ...source.matchAll(
              /export (?:async )?function (GET|POST|PATCH|DELETE)/g,
            ),
          ].map((m) => m[1].toLowerCase());
          if (source.includes("{ GET, POST }")) methods.push("get", "post");
          for (const method of methods)
            expect(doc.paths[url]?.[method], `${method} ${url}`).toBeTruthy();
        }
      }
    }
    walk("src/app/api");
    expect(JSON.stringify(doc.paths["/api/widget/csat"])).toContain(
      '"maximum":5',
    );
    expect(JSON.stringify(doc.paths["/api/widget/csat"])).toContain(
      "WidgetBearer",
    );
    expect(JSON.stringify(doc.paths["/api/analytics"])).toContain(
      "SessionCookie",
    );
  });
});
