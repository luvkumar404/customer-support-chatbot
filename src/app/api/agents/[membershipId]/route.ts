import { api, assertSameOrigin, readJson } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { roleSchema } from "@/schemas/auth";
import {
  changeRole,
  removeAgent,
} from "@/server/services/organization.service";

type Context = { params: Promise<{ membershipId: string }> };
export async function PATCH(request: Request, context: Context) {
  return api(async () => {
    assertSameOrigin(request);
    const actor = await requireActor();
    await changeRole(
      actor,
      (await context.params).membershipId,
      await readJson(request, roleSchema),
    );
    return { updated: true };
  });
}
export async function DELETE(request: Request, context: Context) {
  return api(async () => {
    assertSameOrigin(request);
    await removeAgent(
      await requireActor(),
      (await context.params).membershipId,
    );
    return { removed: true };
  });
}
