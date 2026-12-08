import { createHmac, timingSafeEqual } from "node:crypto";
import { getAuthEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { widgetClaimsSchema, type WidgetClaims } from "@/schemas/widget";

function signature(payload: string) {
  return createHmac("sha256", getAuthEnv().AUTH_SECRET)
    .update(`relay-widget-v1:${payload}`)
    .digest();
}
export function signWidgetToken(
  input: Omit<WidgetClaims, "version" | "expiresAt">,
) {
  const claims = widgetClaimsSchema.parse({
    ...input,
    version: 1,
    expiresAt: Math.floor(Date.now() / 1000) + 30 * 86400,
  });
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${payload}.${signature(payload).toString("base64url")}`;
}
export function verifyWidgetToken(token: string): WidgetClaims {
  try {
    if (token.length > 3000) throw new Error();
    const parts = token.split(".");
    if (parts.length !== 2 || !parts.every((p) => /^[a-zA-Z0-9_-]+$/.test(p)))
      throw new Error();
    const expected = signature(parts[0]);
    const actual = Buffer.from(parts[1], "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
      throw new Error();
    const claims = widgetClaimsSchema.parse(
      JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")),
    );
    if (claims.expiresAt <= Math.floor(Date.now() / 1000)) throw new Error();
    return claims;
  } catch {
    throw new AppError(
      401,
      "Your support session has expired. Reopen the chat to continue.",
    );
  }
}
