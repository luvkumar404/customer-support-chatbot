import { api, assertSameOrigin, readJson } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { widgetSettingsSchema } from "@/schemas/widget";
import {
  getWidgetSettings,
  saveWidgetSettings,
} from "@/server/services/widget.service";
export async function GET() {
  return api(async () => getWidgetSettings(await requireActor()));
}
export async function PATCH(request: Request) {
  return api(async () => {
    assertSameOrigin(request);
    return saveWidgetSettings(
      await requireActor(),
      await readJson(request, widgetSettingsSchema),
    );
  });
}
