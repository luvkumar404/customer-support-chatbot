import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseAgent, canTransition } from "@/server/services/assignment";
import {
  signCustomerSocketToken,
  verifyCustomerSocketToken,
} from "@/lib/live-token";
import { signWidgetToken } from "@/lib/widget-token";
import { availabilityInput, messageInput } from "@/schemas/live";
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
describe("handoff assignment and state rules", () => {
  it("selects the least-loaded eligible agent, then the longest idle agent", () => {
    const agents = [
      { membershipId: "busy", load: 2, maxConcurrent: 2, lastAssignedAt: null },
      {
        membershipId: "loaded",
        load: 1,
        maxConcurrent: 3,
        lastAssignedAt: null,
      },
      {
        membershipId: "recent",
        load: 0,
        maxConcurrent: 3,
        lastAssignedAt: new Date(500),
      },
      {
        membershipId: "idle",
        load: 0,
        maxConcurrent: 3,
        lastAssignedAt: new Date(100),
      },
    ];
    expect(chooseAgent(agents)?.membershipId).toBe("idle");
    expect(chooseAgent([agents[0]])).toBeUndefined();
    expect(chooseAgent([])).toBeUndefined();
  });
  it("rejects closed handoffs and invalid return-to-AI transitions", () => {
    expect(canTransition("AI", "handoff")).toBe(true);
    expect(canTransition("CLOSED", "handoff")).toBe(false);
    expect(canTransition("HUMAN", "return_ai")).toBe(true);
    expect(canTransition("WAITING_HUMAN", "return_ai")).toBe(false);
    expect(canTransition("CLOSED", "close")).toBe(false);
  });
  it("validates capacity, message length and identity overrides", () => {
    expect(
      availabilityInput.safeParse({ status: "ONLINE", maxConcurrent: 0 })
        .success,
    ).toBe(false);
    expect(
      messageInput.safeParse({
        conversationId: "c",
        clientMessageId: "invalid",
        content: "hello",
        organizationId: "foreign",
      }).success,
    ).toBe(false);
  });
  it("uses short-lived customer tokens that cannot be replaced by widget session tokens", () => {
    vi.stubEnv("AUTH_SECRET", "live-unit-test-only-secret-123456789012345");
    vi.stubEnv("AUTH_URL", "http://localhost:3000");
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-08T00:00:00Z"));
    const claims = {
      version: 1 as const,
      customerId: "c",
      organizationId: "o",
      key: "31b44589-019f-4912-9db4-f061d588c948",
      origin: "https://example.com",
      expiresAt: Math.floor(Date.now() / 1000) + 86400,
    };
    const token = signCustomerSocketToken(claims);
    expect(verifyCustomerSocketToken(token).customerId).toBe("c");
    expect(() => verifyCustomerSocketToken(signWidgetToken(claims))).toThrow();
    vi.advanceTimersByTime(301000);
    expect(() => verifyCustomerSocketToken(token)).toThrow();
  });
});
