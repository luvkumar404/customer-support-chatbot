import { NextResponse, type NextRequest } from "next/server";
import { originSchema } from "@/schemas/widget";
export function proxy(request: NextRequest) {
  const origin = originSchema.safeParse(
    request.nextUrl.searchParams.get("parentOrigin"),
  );
  const response = NextResponse.next();
  // The page also validates this origin against the organization's allowlist.
  response.headers.set(
    "Content-Security-Policy",
    `frame-ancestors ${origin.success ? origin.data : "'none'"}; object-src 'none'; base-uri 'self'`,
  );
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
export const config = { matcher: "/widget" };
