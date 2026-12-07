import { getPrisma } from "@/lib/prisma";
import { AppError } from "@/lib/errors";

// Global identity lookups are restricted to authentication and invitation capabilities.
export const identityRepository = {
  findUserByEmail(email: string) {
    return getPrisma().user.findUnique({
      where: { email },
      include: { memberships: { orderBy: { createdAt: "asc" }, take: 1 } },
    });
  },
  membership(userId: string, organizationId: string) {
    return getPrisma().membership.findUnique({
      where: { userId_organizationId: { userId, organizationId } },
      include: {
        organization: true,
        user: { select: { id: true, email: true, name: true } },
      },
    });
  },
  organizations(userId: string) {
    return getPrisma().membership.findMany({
      where: { userId },
      select: { organization: { select: { id: true, name: true } } },
      orderBy: { createdAt: "asc" },
    });
  },
  register(data: {
    email: string;
    name: string;
    passwordHash: string;
    organizationName: string;
    slug: string;
  }) {
    return getPrisma().$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: data.email,
          name: data.name,
          passwordHash: data.passwordHash,
        },
      });
      const organization = await tx.organization.create({
        data: {
          name: data.organizationName,
          slug: data.slug,
          memberships: { create: { userId: user.id, role: "OWNER" } },
        },
      });
      return { userId: user.id, organizationId: organization.id };
    });
  },
  invitation(tokenHash: string) {
    return getPrisma().invitation.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        organizationId: true,
        email: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
        organization: { select: { name: true } },
      },
    });
  },
  acceptInvitation(
    tokenHash: string,
    account: { userId: string } | { name: string; passwordHash: string },
  ) {
    return getPrisma().$transaction(async (tx) => {
      const now = new Date();
      const invite = await tx.invitation.findUnique({ where: { tokenHash } });
      if (
        !invite ||
        invite.acceptedAt ||
        invite.revokedAt ||
        invite.expiresAt <= now
      )
        throw new AppError(410, "This invitation is invalid or has expired.");
      const user =
        "userId" in account
          ? await tx.user.findUnique({ where: { id: account.userId } })
          : await tx.user.create({
              data: {
                email: invite.email,
                name: account.name,
                passwordHash: account.passwordHash,
              },
            });
      if (!user || user.email !== invite.email)
        throw new AppError(
          403,
          "Sign in with the email address this invitation was sent to.",
        );
      const claimed = await tx.invitation.updateMany({
        where: {
          id: invite.id,
          organizationId: invite.organizationId,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: { acceptedAt: now },
      });
      if (claimed.count !== 1)
        throw new AppError(410, "This invitation has already been used.");
      await tx.membership.create({
        data: {
          organizationId: invite.organizationId,
          userId: user.id,
          role: "AGENT",
        },
      });
      return { email: user.email, organizationId: invite.organizationId };
    });
  },
};
