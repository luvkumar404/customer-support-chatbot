import { auth, updateSession } from "@/lib/auth";
import { api, assertSameOrigin, readJson } from "@/lib/api";
import { AppError } from "@/lib/errors";
import { switchOrganizationSchema } from "@/schemas/auth";
import { validateOrganizationSwitch } from "@/server/services/organization.service";

export async function POST(request: Request) {
  return api(async () => {
    assertSameOrigin(request);
    const session = await auth();
    if (!session?.user.id) throw new AppError(401, "Sign in to continue.");
    const { organizationId } = await readJson(
      request,
      switchOrganizationSchema,
    );
    await validateOrganizationSwitch(session.user.id, organizationId);
    await updateSession({ user: { organizationId } });
    return { switched: true };
  });
}
