import { api, readJson } from "@/lib/api";
import { widgetRequest } from "@/lib/widget-request";
import { chatSchema } from "@/schemas/chat";
import { chatResponse } from "@/lib/chat-stream";
import { prepareWidgetChat } from "@/server/services/widget.service";
export const runtime = "nodejs";
export const maxDuration = 150;
export async function POST(request: Request) {
  return api(async () => {
    const token = await widgetRequest(request, "chat");
    const input = await readJson(request, chatSchema);
    const abort = new AbortController();
    return chatResponse(
      await prepareWidgetChat(
        token,
        input,
        AbortSignal.any([
          request.signal,
          abort.signal,
          AbortSignal.timeout(140000),
        ]),
      ),
      abort,
    );
  });
}
