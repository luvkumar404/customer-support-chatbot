import { z } from "zod";
import { api, readJson } from "@/lib/api";
import { widgetRequest } from "@/lib/widget-request";
import { widgetHistory } from "@/server/services/widget.service";
const schema = z
  .object({ conversationId: z.string().min(1).max(100) })
  .strict();
export async function POST(request: Request) {
  return api(async () => {
    const token = await widgetRequest(request, "read");
    const input = await readJson(request, schema);
    return widgetHistory(token, input.conversationId);
  });
}
