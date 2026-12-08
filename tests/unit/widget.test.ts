import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  originSchema,
  widgetSettingsSchema,
  defaultWidgetSettings,
} from "@/schemas/widget";
import { signWidgetToken, verifyWidgetToken } from "@/lib/widget-token";
import { readChatStream } from "@/lib/read-chat-stream";
import { widgetIp } from "@/server/services/widget-limit.service";
import { api } from "@/lib/api";
import { RateLimitError } from "@/server/services/widget-limit.service";
import { proxy } from "@/proxy";
import { NextRequest } from "next/server";
const key = "4f08973f-ce89-498d-a0d7-75f5387a03f3";
beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", "widget-unit-test-only-secret-123456789012345");
  vi.stubEnv("AUTH_URL", "http://localhost:3000");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
describe("widget trust boundaries", () => {
  it.each([
    "https://example.com",
    "http://localhost:8080",
    "http://127.0.0.1:8080",
  ])("accepts exact origin %s", (value) =>
    expect(originSchema.safeParse(value).success).toBe(true),
  );
  it.each([
    "https://example.com/",
    "https://example.com/path",
    "https://*.example.com",
    "http://example.com",
    "null",
    "javascript:alert(1)",
    "https://u:p@example.com",
    "https://example.com?x=1",
    "https://example.com 'unsafe-inline'",
    "https://example.com;default-src",
  ])("rejects unsafe origin %s", (value) =>
    expect(originSchema.safeParse(value).success).toBe(false),
  );
  it("requires an allowlist when enabled and rejects arbitrary CSS", () => {
    expect(
      widgetSettingsSchema.safeParse({
        ...defaultWidgetSettings,
        enabled: true,
      }).success,
    ).toBe(false);
    expect(
      widgetSettingsSchema.safeParse({
        ...defaultWidgetSettings,
        brandColor: "red;background:url(evil)",
      }).success,
    ).toBe(false);
    expect(
      widgetSettingsSchema.safeParse({
        ...defaultWidgetSettings,
        allowedOrigins: ["https://example.com", "https://example.com"],
      }).success,
    ).toBe(false);
  });
  it("signs tenant/customer/origin-bound tokens and rejects tampering and expiration", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-08T00:00:00Z"));
    const token = signWidgetToken({
      key,
      customerId: "customer-a",
      organizationId: "org-a",
      origin: "https://example.com",
    });
    expect(verifyWidgetToken(token)).toMatchObject({
      customerId: "customer-a",
      organizationId: "org-a",
      origin: "https://example.com",
    });
    const parts = token.split(".");
    const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString());
    payload.organizationId = "foreign";
    expect(() =>
      verifyWidgetToken(
        `${Buffer.from(JSON.stringify(payload)).toString("base64url")}.${parts[1]}`,
      ),
    ).toThrow();
    vi.advanceTimersByTime(31 * 86400000);
    expect(() => verifyWidgetToken(token)).toThrow();
    expect(() => verifyWidgetToken("invalid")).toThrow();
  });
  it("ignores untrusted forwarded IPs", () => {
    const request = new Request("http://localhost", {
      headers: { "x-forwarded-for": "203.0.113.7, 10.0.0.1" },
    });
    vi.stubEnv("WIDGET_TRUST_PROXY", "false");
    expect(widgetIp(request)).toBe("direct");
    vi.stubEnv("WIDGET_TRUST_PROXY", "true");
    expect(widgetIp(request)).toBe("203.0.113.7");
  });
  it("returns Retry-After on a rate-limit failure", async () => {
    const response = await api(async () => {
      throw new RateLimitError(35);
    });
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("35");
  });
  it("sets frame ancestors to a validated exact parent, and denies invalid parents", () => {
    const response = proxy(
      new NextRequest(
        "http://localhost/widget?parentOrigin=https%3A%2F%2Fexample.com",
      ),
    );
    expect(response.headers.get("content-security-policy")).toContain(
      "frame-ancestors https://example.com;",
    );
    expect(
      proxy(
        new NextRequest("http://localhost/widget?parentOrigin=null"),
      ).headers.get("content-security-policy"),
    ).toContain("frame-ancestors 'none'");
  });
});
describe("shared SSE reader", () => {
  it("decodes split UTF-8 tokens and requires a completed answer", async () => {
    const events = [
      { type: "delta", text: "Hello €" },
      {
        type: "done",
        sources: [],
        provider: "fixture",
        messageId: "m",
        handoffSuggested: false,
      },
    ];
    const bytes = new TextEncoder().encode(
      events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""),
    );
    const response = new Response(
      new ReadableStream({
        start(c) {
          for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
          c.close();
        },
      }),
    );
    const callback = vi.fn();
    await readChatStream(response, callback);
    expect(callback.mock.calls[0][0]).toEqual(events[0]);
    await expect(
      readChatStream(
        new Response('data: {"type":"delta","text":"partial"}\n\n'),
        () => {},
      ),
    ).rejects.toThrow("interrupted");
  });
});
