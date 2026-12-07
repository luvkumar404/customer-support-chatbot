import { api, assertSameOrigin } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { revokeInvitation } from "@/server/services/organization.service";
export async function DELETE(
  request: Request,
  context: { params: Promise<{ invitationId: string }> },
) {
  return api(async () => {
    assertSameOrigin(request);
    await revokeInvitation(
      await requireActor(),
      (await context.params).invitationId,
    );
    return { revoked: true };
  });
}
