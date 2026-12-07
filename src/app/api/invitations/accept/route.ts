import { auth, updateSession } from "@/lib/auth";
import { api, assertSameOrigin, readJson } from "@/lib/api";
import { acceptInvitationSchema, invitedRegisterSchema } from "@/schemas/auth";
import {
  acceptInvitation,
  registerInvitedAccount,
} from "@/server/services/auth.service";

export async function POST(request: Request) {
  return api(async () => {
    assertSameOrigin(request);
    const session = await auth();
    if (session?.user.id) {
      const { token } = await readJson(request, acceptInvitationSchema);
      const result = await acceptInvitation(session.user.id, token);
      await updateSession({ user: { organizationId: result.organizationId } });
      return { joined: true };
    }
    const result = await registerInvitedAccount(
      await readJson(request, invitedRegisterSchema),
    );
    return { joined: true, email: result.email };
  }, 201);
}
