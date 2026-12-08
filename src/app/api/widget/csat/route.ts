import { api, readJson } from "@/lib/api";
import { widgetRequest } from "@/lib/widget-request";
import { authenticateWidget } from "@/server/services/widget.service";
import { AnalyticsRepository } from "@/server/repositories/analytics.repository";
import { csatSchema, closeConversationSchema } from "@/schemas/analytics";
import { z } from "zod";
export async function POST(request: Request) {
  return api(async () => {
    const claims = await authenticateWidget(
      await widgetRequest(request, "read"),
    );
    const input = await readJson(
      request,
      z.union([csatSchema, closeConversationSchema]),
    );
    return new AnalyticsRepository(claims.organizationId).csat(
      claims.customerId,
      input.conversationId,
      "score" in input ? input.score : undefined,
      "comment" in input ? input.comment : "",
    );
  });
}
