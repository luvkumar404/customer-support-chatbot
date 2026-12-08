import { api, readJson } from "@/lib/api";
import { widgetRequest } from "@/lib/widget-request";
import { authenticateWidget } from "@/server/services/widget.service";
import { messageInput } from "@/schemas/live";
import { sendLiveMessage } from "@/server/services/live.service";
export async function POST(request: Request) {
  return api(async () => {
    const claims = await authenticateWidget(
      await widgetRequest(request, "chat"),
    );
    return sendLiveMessage(
      { kind: "customer", ...claims },
      await readJson(request, messageInput),
    );
  });
}
