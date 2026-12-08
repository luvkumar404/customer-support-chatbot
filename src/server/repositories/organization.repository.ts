import { TenantRepository } from "@/server/repositories/tenant.repository";
import type { Role } from "@/types/auth";

const memberSelect = {
  id: true,
  organizationId: true,
  role: true,
  createdAt: true,
  user: { select: { id: true, name: true, email: true } },
} as const;
const invitationSelect = {
  id: true,
  email: true,
  createdAt: true,
  expiresAt: true,
  acceptedAt: true,
  revokedAt: true,
} as const;

export class OrganizationRepository extends TenantRepository {
  organization() {
    return this.db.organization.findUnique({
      where: { id: this.organizationId },
      select: { id: true, name: true, slug: true, createdAt: true },
    });
  }
  updateOrganization(name: string) {
    return this.db.organization.update({
      where: { id: this.organizationId },
      data: { name },
      select: { id: true, name: true, slug: true },
    });
  }
  members() {
    return this.db.membership.findMany({
      where: this.scope({}),
      select: memberSelect,
      orderBy: { createdAt: "asc" },
    });
  }
  member(id: string) {
    return this.db.membership.findFirst({
      where: this.scope({ id }),
      select: memberSelect,
    });
  }
  memberByEmail(email: string) {
    return this.db.membership.findFirst({
      where: this.scope({ user: { email } }),
      select: { id: true },
    });
  }
  countMembers() {
    return this.db.membership.count({ where: this.scope({}) });
  }
  updateRole(id: string, role: Exclude<Role, "OWNER">) {
    return this.db.membership.updateMany({
      where: this.scope({ id, role: { not: "OWNER" } }),
      data: { role },
    });
  }
  removeMember(id: string, actorRole: Role) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${this.organizationId} FOR UPDATE`;
      return tx.membership.deleteMany({
        where: this.scope({
          id,
          role: actorRole === "OWNER" ? { not: "OWNER" } : "AGENT",
        }),
      });
    });
  }
  invitations() {
    return this.db.invitation.findMany({
      where: this.scope({}),
      select: invitationSelect,
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  }
  invitation(id: string) {
    return this.db.invitation.findFirst({
      where: this.scope({ id }),
      select: invitationSelect,
    });
  }
  revokeInvitation(id: string) {
    return this.db.invitation.updateMany({
      where: this.scope({ id, acceptedAt: null, revokedAt: null }),
      data: { revokedAt: new Date() },
    });
  }
  createInvitation(data: {
    email: string;
    tokenHash: string;
    invitedById: string;
    expiresAt: Date;
  }) {
    return this.db.$transaction(async (tx) => {
      await tx.invitation.updateMany({
        where: this.scope({
          email: data.email,
          acceptedAt: null,
          revokedAt: null,
        }),
        data: { revokedAt: new Date() },
      });
      return tx.invitation.create({
        data: { ...data, organizationId: this.organizationId },
        select: invitationSelect,
      });
    });
  }
}
