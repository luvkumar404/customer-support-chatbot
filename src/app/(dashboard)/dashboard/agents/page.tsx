import { requireDashboardSession } from "@/lib/session";
import { can } from "@/lib/authorization";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { TeamManager } from "@/components/dashboard/team-manager";
import {
  listAgents,
  listInvitations,
} from "@/server/services/organization.service";

export default async function AgentsPage() {
  const session = await requireDashboardSession();
  const org = session.organization!;
  if (!can(org.role, "members:read")) return <AccessDenied />;
  const actor = {
    userId: session.user.id,
    membershipId: org.membershipId,
    organizationId: org.id,
    role: org.role,
  };
  const [members, invites] = await Promise.all([
    listAgents(actor),
    listInvitations(actor),
  ]);
  const now = new Date();
  const invitations = invites.map((invite) => ({
    id: invite.id,
    email: invite.email,
    expiresAt: invite.expiresAt.toLocaleDateString("en", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }),
    status: invite.acceptedAt
      ? "Accepted"
      : invite.revokedAt
        ? "Revoked"
        : invite.expiresAt <= now
          ? "Expired"
          : "Pending",
  }));
  return (
    <div>
      <p className="text-xs text-muted-foreground">
        People behind your support
      </p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">Team</h1>
      <p className="mb-8 mt-3 text-sm text-muted-foreground">
        A shared workspace. The right access for everyone.
      </p>
      <TeamManager
        members={members}
        invitations={invitations}
        role={org.role}
        ownMembershipId={org.membershipId}
      />
    </div>
  );
}
