import { randomBytes } from "node:crypto";
import { authorize } from "@/lib/authorization";
import { AppError } from "@/lib/errors";
import { getAuthEnv } from "@/lib/env";
import { logger } from "@/lib/logger";
import { OrganizationRepository } from "@/server/repositories/organization.repository";
import { identityRepository } from "@/server/repositories/identity.repository";
import { deliverInvitation } from "@/server/providers/email";
import { hashInvitationToken } from "@/server/services/auth.service";
import { invitationSchema, settingsSchema, roleSchema } from "@/schemas/auth";
import type { Actor } from "@/types/auth";

const resource = (actor: Actor) => ({ organizationId: actor.organizationId });

export async function getOrganization(actor: Actor) {
  authorize(actor, "organization:read", resource(actor));
  const repository = new OrganizationRepository(actor.organizationId);
  const organization = await repository.organization();
  if (!organization) throw new AppError(404, "Organization not found.");
  return { ...organization, memberCount: await repository.countMembers() };
}

export async function updateOrganization(actor: Actor, input: unknown) {
  authorize(actor, "organization:update", resource(actor));
  return new OrganizationRepository(actor.organizationId).updateOrganization(
    settingsSchema.parse(input).name,
  );
}

export async function listAgents(actor: Actor) {
  authorize(actor, "members:read", resource(actor));
  return new OrganizationRepository(actor.organizationId).members();
}

export async function changeRole(
  actor: Actor,
  membershipId: string,
  input: unknown,
) {
  authorize(actor, "members:role", resource(actor));
  const { role } = roleSchema.parse(input);
  const repository = new OrganizationRepository(actor.organizationId);
  const member = await repository.member(membershipId);
  if (!member) throw new AppError(404, "Team member not found.");
  if (member.role === "OWNER" || member.id === actor.membershipId)
    throw new AppError(403, "The owner's role cannot be changed.");
  const result = await repository.updateRole(member.id, role);
  if (result.count !== 1)
    throw new AppError(409, "The member changed. Refresh and try again.");
}

export async function removeAgent(actor: Actor, membershipId: string) {
  authorize(actor, "members:remove", resource(actor));
  const repository = new OrganizationRepository(actor.organizationId);
  const member = await repository.member(membershipId);
  if (!member) throw new AppError(404, "Team member not found.");
  if (
    member.id === actor.membershipId ||
    member.role === "OWNER" ||
    (actor.role === "ADMIN" && member.role !== "AGENT")
  )
    throw new AppError(403, "You cannot remove this team member.");
  const result = await repository.removeMember(member.id, actor.role);
  if (result.count !== 1)
    throw new AppError(409, "The member changed. Refresh and try again.");
}

export async function listInvitations(actor: Actor) {
  authorize(actor, "invitations:manage", resource(actor));
  return new OrganizationRepository(actor.organizationId).invitations();
}

export async function createInvitation(actor: Actor, input: unknown) {
  authorize(actor, "invitations:manage", resource(actor));
  const { email } = invitationSchema.parse(input);
  const repository = new OrganizationRepository(actor.organizationId);
  if (await repository.memberByEmail(email))
    throw new AppError(409, "This person is already a member of your team.");
  const token = randomBytes(32).toString("hex");
  const invitation = await repository.createInvitation({
    email,
    tokenHash: hashInvitationToken(token),
    invitedById: actor.membershipId,
    expiresAt: new Date(Date.now() + 7 * 86400000),
  });
  const acceptUrl = new URL(
    `/invite/${token}`,
    getAuthEnv().AUTH_URL,
  ).toString();
  let delivery: "link" | "email" | "failed" = "link";
  try {
    delivery = await deliverInvitation(email, acceptUrl);
  } catch {
    delivery = "failed";
    logger.warn(
      { organizationId: actor.organizationId, invitationId: invitation.id },
      "Invitation email delivery failed",
    );
  }
  return {
    id: invitation.id,
    expiresAt: invitation.expiresAt,
    acceptUrl,
    delivery,
  };
}

export async function revokeInvitation(actor: Actor, invitationId: string) {
  authorize(actor, "invitations:manage", resource(actor));
  const repository = new OrganizationRepository(actor.organizationId);
  if (!(await repository.invitation(invitationId)))
    throw new AppError(404, "Invitation not found.");
  const result = await repository.revokeInvitation(invitationId);
  if (result.count !== 1)
    throw new AppError(409, "This invitation is no longer pending.");
}

export async function listMyOrganizations(actor: Actor) {
  return identityRepository.organizations(actor.userId);
}

export async function validateOrganizationSwitch(
  userId: string,
  organizationId: string,
) {
  if (!(await identityRepository.membership(userId, organizationId)))
    throw new AppError(403, "You are not a member of this organization.");
  return organizationId;
}
