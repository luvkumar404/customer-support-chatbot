import { api, assertSameOrigin, readJson } from "@/lib/api";
import { widgetSessionSchema } from "@/schemas/widget";
import { createWidgetSession } from "@/server/services/widget.service";
import {
  consumeWidgetLimit,
  widgetIp,
} from "@/server/services/widget-limit.service";
export async function POST(request: Request) {
  return api(async () => {
    assertSameOrigin(request);
    await consumeWidgetLimit("session", `ip:${widgetIp(request)}`);
    const input = await readJson(request, widgetSessionSchema);
    await consumeWidgetLimit("session", `${input.key}:ip:${widgetIp(request)}`);
    return createWidgetSession(input);
  });
}
