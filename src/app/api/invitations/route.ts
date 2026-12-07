import { api, assertSameOrigin, readJson } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { invitationSchema } from "@/schemas/auth";
import {
  createInvitation,
  listInvitations,
} from "@/server/services/organization.service";
export async function GET() {
  return api(async () => listInvitations(await requireActor()));
}
export async function POST(request: Request) {
  return api(async () => {
    assertSameOrigin(request);
    const actor = await requireActor();
    return createInvitation(actor, await readJson(request, invitationSchema));
  }, 201);
}
