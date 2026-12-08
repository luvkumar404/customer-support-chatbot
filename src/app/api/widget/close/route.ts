import { api, readJson } from "@/lib/api";
import { widgetRequest } from "@/lib/widget-request";
import { authenticateWidget } from "@/server/services/widget.service";
import { AnalyticsRepository } from "@/server/repositories/analytics.repository";
import { closeConversationSchema } from "@/schemas/analytics";
export async function POST(request: Request) {
  return api(async () => {
    const claims = await authenticateWidget(
      await widgetRequest(request, "read"),
    );
    const input = await readJson(request, closeConversationSchema);
    return new AnalyticsRepository(claims.organizationId).close(
      claims.customerId,
      input.conversationId,
    );
  });
}
