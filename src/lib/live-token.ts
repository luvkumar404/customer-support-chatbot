import { createHmac, timingSafeEqual } from "node:crypto";
import { getAuthEnv } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { customerSocketClaims } from "@/schemas/live";
import type { WidgetClaims } from "@/schemas/widget";
function signature(value: string) {
  return createHmac("sha256", getAuthEnv().AUTH_SECRET)
    .update(`relay-live-customer-v1:${value}`)
    .digest();
}
export function signCustomerSocketToken(claims: WidgetClaims) {
  const data = customerSocketClaims.parse({
    audience: "relay-live-customer-v1",
    key: claims.key,
    origin: claims.origin,
    customerId: claims.customerId,
    organizationId: claims.organizationId,
    expiresAt: Math.min(claims.expiresAt, Math.floor(Date.now() / 1000) + 300),
  });
  const payload = Buffer.from(JSON.stringify(data)).toString("base64url");
  return `${payload}.${signature(payload).toString("base64url")}`;
}
export function verifyCustomerSocketToken(token: string) {
  try {
    if (token.length > 3000) throw new Error();
    const parts = token.split(".");
    if (parts.length !== 2) throw new Error();
    const sig = Buffer.from(parts[1], "base64url");
    const expected = signature(parts[0]);
    if (sig.length !== expected.length || !timingSafeEqual(sig, expected))
      throw new Error();
    const data = customerSocketClaims.parse(
      JSON.parse(Buffer.from(parts[0], "base64url").toString()),
    );
    if (data.expiresAt <= Math.floor(Date.now() / 1000)) throw new Error();
    return data;
  } catch {
    throw new AppError(401, "Reconnect to continue live chat.");
  }
}
