import { assertSameOrigin } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { authenticateWidget } from "@/server/services/widget.service";
import {
  consumeWidgetLimit,
  widgetIp,
} from "@/server/services/widget-limit.service";

export async function widgetRequest(request: Request, kind: "chat" | "read") {
  // All fetches originate inside our iframe. Cross-origin hosts use postMessage;
  // no credentialed CORS access to dashboard or public endpoints is needed.
  assertSameOrigin(request);
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer ([a-zA-Z0-9_.-]+)$/)?.[1];
  if (!token) throw new AppError(401, "A support session is required.");
  const claims = await authenticateWidget(token);
  await consumeWidgetLimit(kind, `${claims.key}:ip:${widgetIp(request)}`);
  await consumeWidgetLimit(kind, `${claims.key}:customer:${claims.customerId}`);
  return token;
}
