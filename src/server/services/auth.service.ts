import { randomBytes, createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { identityRepository } from "@/server/repositories/identity.repository";
import {
  hashPassword,
  verifyPassword,
  dummyPasswordHash,
} from "@/lib/password";
import { AppError } from "@/lib/errors";
import {
  registerSchema,
  loginSchema,
  invitedRegisterSchema,
  tokenSchema,
} from "@/schemas/auth";

export const hashInvitationToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

function accountConflict(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  )
    throw new AppError(
      409,
      "An account or membership already exists. Try signing in instead.",
    );
  throw error;
}

export async function registerAccount(input: unknown) {
  const data = registerSchema.parse(input);
  const passwordHash = await hashPassword(data.password);
  const prefix =
    data.organizationName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 45) || "workspace";
  try {
    return await identityRepository.register({
      ...data,
      passwordHash,
      slug: `${prefix}-${randomBytes(6).toString("hex")}`,
    });
  } catch (error) {
    accountConflict(error);
  }
}

export async function authenticateCredentials(input: unknown) {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return null;
  const user = await identityRepository.findUserByEmail(parsed.data.email);
  const valid = await verifyPassword(
    parsed.data.password,
    user?.passwordHash ?? dummyPasswordHash,
  );
  if (!valid || !user || !user.memberships[0]) return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    organizationId: user.memberships[0].organizationId,
  };
}

export async function getInvitationPreview(token: string) {
  if (!tokenSchema.safeParse(token).success)
    throw new AppError(410, "This invitation is invalid or has expired.");
  const invite = await identityRepository.invitation(
    hashInvitationToken(token),
  );
  if (
    !invite ||
    invite.acceptedAt ||
    invite.revokedAt ||
    invite.expiresAt <= new Date()
  )
    throw new AppError(410, "This invitation is invalid or has expired.");
  return {
    email: invite.email,
    organizationName: invite.organization.name,
    expiresAt: invite.expiresAt,
  };
}

export async function registerInvitedAccount(input: unknown) {
  const data = invitedRegisterSchema.parse(input);
  await getInvitationPreview(data.token);
  const passwordHash = await hashPassword(data.password);
  try {
    return await identityRepository.acceptInvitation(
      hashInvitationToken(data.token),
      { name: data.name, passwordHash },
    );
  } catch (error) {
    accountConflict(error);
  }
}

export async function acceptInvitation(userId: string, token: string) {
  tokenSchema.parse(token);
  try {
    return await identityRepository.acceptInvitation(
      hashInvitationToken(token),
      { userId },
    );
  } catch (error) {
    accountConflict(error);
  }
}
