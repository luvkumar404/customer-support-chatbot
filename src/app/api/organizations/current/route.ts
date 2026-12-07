import { api, assertSameOrigin, readJson } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { settingsSchema } from "@/schemas/auth";
import {
  getOrganization,
  updateOrganization,
} from "@/server/services/organization.service";

export async function GET() {
  return api(async () => getOrganization(await requireActor()));
}
export async function PATCH(request: Request) {
  return api(async () => {
    assertSameOrigin(request);
    const actor = await requireActor();
    return updateOrganization(actor, await readJson(request, settingsSchema));
  });
}
