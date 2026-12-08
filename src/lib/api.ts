import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { getAuthEnv } from "@/lib/env";
import { RateLimitError } from "@/server/services/widget-limit.service";

export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const allowed = [
    new URL(request.url).origin,
    new URL(getAuthEnv().AUTH_URL).origin,
  ];
  if (!origin || !allowed.includes(origin))
    throw new AppError(403, "Request origin is not allowed.");
}

export async function readJson<T>(
  request: Request,
  schema: z.ZodType<T>,
  maxBytes = 16384,
): Promise<T> {
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    throw new AppError(415, "Send JSON content.");
  const reader = request.body?.getReader();
  if (!reader) throw new AppError(400, "Request body is required.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new AppError(413, "Request body is too large.");
    }
    chunks.push(value);
  }
  let input: unknown;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new AppError(400, "Invalid JSON body.");
  }
  return schema.parse(input);
}

export async function api<T>(handler: () => Promise<T>, status = 200) {
  const requestId = randomUUID();
  const headers = { "Cache-Control": "no-store", "X-Request-Id": requestId };
  try {
    const result = await handler();
    if (result instanceof Response) {
      for (const [name, value] of Object.entries(headers))
        result.headers.set(name, value);
      return result;
    }
    return Response.json(result, { status, headers });
  } catch (error) {
    if (error instanceof AppError)
      return Response.json(
        { error: error.message },
        {
          status: error.status,
          headers: {
            ...headers,
            ...(error instanceof RateLimitError
              ? { "Retry-After": String(error.retryAfter) }
              : {}),
          },
        },
      );
    if (error instanceof z.ZodError)
      return Response.json(
        { error: error.issues[0]?.message ?? "Check your input." },
        { status: 400, headers },
      );
    logger.error(
      {
        requestId,
        errorType: error instanceof Error ? error.name : "Unknown",
        errorCode:
          typeof error === "object" && error !== null && "code" in error
            ? String(error.code)
            : undefined,
      },
      "API request failed",
    );
    return Response.json(
      { error: "Something went wrong. Please try again." },
      { status: 500, headers },
    );
  }
}
