import { api, assertSameOrigin, readJson } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { chatSettingsSchema } from "@/schemas/chat";
import {
  getChatSettings,
  saveChatSettings,
} from "@/server/services/chat.service";
export async function GET() {
  return api(async () => getChatSettings(await requireActor()));
}
export async function PATCH(request: Request) {
  return api(async () => {
    assertSameOrigin(request);
    return saveChatSettings(
      await requireActor(),
      await readJson(request, chatSettingsSchema),
    );
  });
}
