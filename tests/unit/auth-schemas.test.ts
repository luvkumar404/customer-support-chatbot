import { describe, expect, it } from "vitest";
import {
  registerSchema,
  passwordSchema,
  roleSchema,
  tokenSchema,
} from "@/schemas/auth";
import { authEnvSchema } from "@/lib/env";

const valid = {
  name: "Alex Morgan",
  email: " ALEX@example.com ",
  password: "correct horse battery",
  organizationName: "Acme",
};
describe("auth input boundaries", () => {
  it("normalizes identities without changing passwords", () => {
    const result = registerSchema.parse({
      ...valid,
      password: "  a long passphrase  ",
    });
    expect(result.email).toBe("alex@example.com");
    expect(result.password).toBe("  a long passphrase  ");
  });
  it.each([
    { role: "OWNER" },
    { organizationId: "other-org" },
    { userId: "other-user" },
  ])("rejects authority fields on registration", (extra) => {
    expect(registerSchema.safeParse({ ...valid, ...extra }).success).toBe(
      false,
    );
  });
  it("rejects weak passwords and bcrypt byte truncation", () => {
    expect(passwordSchema.safeParse("short").success).toBe(false);
    expect(passwordSchema.safeParse("🔑".repeat(20)).success).toBe(false);
    expect(passwordSchema.safeParse("x".repeat(73)).success).toBe(false);
  });
  it("prevents owner assignment through role updates", () => {
    expect(roleSchema.safeParse({ role: "OWNER" }).success).toBe(false);
    expect(
      roleSchema.safeParse({ role: "ADMIN", organizationId: "other-org" })
        .success,
    ).toBe(false);
  });
  it("requires full entropy invitation tokens", () => {
    expect(tokenSchema.safeParse("guess").success).toBe(false);
    expect(tokenSchema.safeParse("a".repeat(64)).success).toBe(true);
  });
  it("requires an auth secret and sender when SMTP is configured", () => {
    expect(
      authEnvSchema.safeParse({
        AUTH_URL: "http://localhost:3000",
        AUTH_SECRET: "short",
      }).success,
    ).toBe(false);
    expect(
      authEnvSchema.safeParse({
        AUTH_URL: "http://localhost:3000",
        AUTH_SECRET: "x".repeat(32),
        SMTP_URL: "smtp://localhost:1025",
      }).success,
    ).toBe(false);
  });
});
