import { api, readJson } from "@/lib/api";
import { widgetRequest } from "@/lib/widget-request";
import { authenticateWidget } from "@/server/services/widget.service";
import { handoffInput } from "@/schemas/live";
import { LiveRepository } from "@/server/repositories/live.repository";
import { getLiveSnapshot } from "@/server/services/live.service";
export async function POST(request: Request) {
  return api(async () => {
    const claims = await authenticateWidget(
      await widgetRequest(request, "read"),
    );
    const data = await readJson(request, handoffInput);
    const id = await new LiveRepository(claims.organizationId).handoff(
      claims.customerId,
      data.conversationId,
    );
    return getLiveSnapshot({ kind: "customer", ...claims }, id);
  });
}
