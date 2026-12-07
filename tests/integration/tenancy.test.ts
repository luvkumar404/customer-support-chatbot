import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPrisma } from "@/lib/prisma";
import { verifyPassword } from "@/lib/password";
import { OrganizationRepository } from "@/server/repositories/organization.repository";
import { identityRepository } from "@/server/repositories/identity.repository";
import {
  registerAccount,
  authenticateCredentials,
  registerInvitedAccount,
  acceptInvitation,
  getInvitationPreview,
  hashInvitationToken,
} from "@/server/services/auth.service";
import {
  getOrganization,
  updateOrganization,
  listAgents,
  createInvitation,
  revokeInvitation,
  changeRole,
  removeAgent,
  validateOrganizationSwitch,
} from "@/server/services/organization.service";
import type { Actor } from "@/types/auth";

const run = randomUUID();
const password = "test-only long password 2026";
const users: string[] = [];
const organizations: string[] = [];
let a: Actor;
let b: Actor;
const emailA = `owner-a-${run}@example.test`;
const emailB = `owner-b-${run}@example.test`;

async function owner(email: string, name: string) {
  const result = await registerAccount({
    email,
    name: "Test Owner",
    password,
    organizationName: name,
  });
  users.push(result.userId);
  organizations.push(result.organizationId);
  const member = await identityRepository.membership(
    result.userId,
    result.organizationId,
  );
  return {
    userId: result.userId,
    organizationId: result.organizationId,
    membershipId: member!.id,
    role: member!.role,
  };
}
function token(url: string) {
  return new URL(url).pathname.split("/").at(-1)!;
}

beforeAll(async () => {
  a = await owner(emailA, `Alpha ${run}`);
  b = await owner(emailB, `Beta ${run}`);
});
afterAll(async () => {
  const db = getPrisma();
  await db.organization.deleteMany({ where: { id: { in: organizations } } });
  await db.user.deleteMany({ where: { id: { in: users } } });
  await db.$disconnect();
});

describe("real database tenancy and identity", () => {
  it("creates owners transactionally with hashed passwords", async () => {
    const user = await identityRepository.findUserByEmail(emailA);
    expect(user!.passwordHash).not.toBe(password);
    expect(await verifyPassword(password, user!.passwordHash)).toBe(true);
    expect(user!.memberships[0].role).toBe("OWNER");
    const before = await getPrisma().organization.count();
    await expect(
      registerAccount({
        email: emailA,
        name: "Duplicate",
        password,
        organizationName: "Must roll back",
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await getPrisma().organization.count()).toBe(before);
  });
  it("authenticates correct credentials and rejects unknown or wrong credentials", async () => {
    expect(
      (await authenticateCredentials({ email: emailA, password }))
        ?.organizationId,
    ).toBe(a.organizationId);
    expect(
      await authenticateCredentials({
        email: emailA,
        password: "wrong password",
      }),
    ).toBeNull();
    expect(
      await authenticateCredentials({
        email: `unknown-${run}@example.test`,
        password,
      }),
    ).toBeNull();
  });
  it("never reads or modifies a foreign membership through a tenant repository", async () => {
    const repo = new OrganizationRepository(a.organizationId);
    expect(await repo.member(b.membershipId)).toBeNull();
    expect(
      (await repo.members()).every(
        (member) => member.organizationId === a.organizationId,
      ),
    ).toBe(true);
    await expect(
      changeRole(a, b.membershipId, { role: "ADMIN" }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(removeAgent(a, b.membershipId)).rejects.toMatchObject({
      status: 404,
    });
    expect(
      (await identityRepository.membership(b.userId, b.organizationId))!.role,
    ).toBe("OWNER");
  });
  it("rejects client-supplied organization IDs and preserves both tenants", async () => {
    await expect(
      updateOrganization(a, {
        name: "Hijacked",
        organizationId: b.organizationId,
      }),
    ).rejects.toThrow();
    expect((await getOrganization(b)).name).toBe(`Beta ${run}`);
    await updateOrganization(a, { name: `Alpha Updated ${run}` });
    expect((await getOrganization(a)).name).toBe(`Alpha Updated ${run}`);
    expect((await getOrganization(b)).name).toBe(`Beta ${run}`);
  });
  it("stores hashed invitation capabilities and denies foreign revocation", async () => {
    const invite = await createInvitation(a, {
      email: `agent-${run}@example.test`,
    });
    const raw = token(invite.acceptUrl);
    const stored = await getPrisma().invitation.findUnique({
      where: { id: invite.id },
    });
    expect(stored!.tokenHash).toBe(hashInvitationToken(raw));
    expect(stored!.tokenHash).not.toBe(raw);
    await expect(revokeInvitation(b, invite.id)).rejects.toMatchObject({
      status: 404,
    });
    const account = await registerInvitedAccount({
      token: raw,
      name: "Test Agent",
      password,
    });
    const user = await identityRepository.findUserByEmail(account.email);
    users.push(user!.id);
    const member = await identityRepository.membership(
      user!.id,
      a.organizationId,
    );
    const agent: Actor = {
      userId: user!.id,
      membershipId: member!.id,
      organizationId: a.organizationId,
      role: member!.role,
    };
    expect(agent.role).toBe("AGENT");
    await expect(listAgents(agent)).rejects.toMatchObject({ status: 403 });
    await expect(
      updateOrganization(agent, { name: "Forbidden" }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      createInvitation(agent, { email: `bad-${run}@example.test` }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(getInvitationPreview(raw)).rejects.toMatchObject({
      status: 410,
    });
    await changeRole(a, member!.id, { role: "ADMIN" });
    const admin = { ...agent, role: "ADMIN" as const };
    expect((await listAgents(admin)).length).toBeGreaterThan(1);
    await expect(
      changeRole(admin, a.membershipId, { role: "AGENT" }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(removeAgent(admin, a.membershipId)).rejects.toMatchObject({
      status: 403,
    });
    await removeAgent(a, member!.id);
    expect(
      await identityRepository.membership(user!.id, a.organizationId),
    ).toBeNull();
  });
  it("rejects expired and revoked invitations without creating accounts", async () => {
    const expiredEmail = `expired-${run}@example.test`;
    const expired = await createInvitation(a, { email: expiredEmail });
    await getPrisma().invitation.update({
      where: { id: expired.id, organizationId: a.organizationId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await expect(
      registerInvitedAccount({
        token: token(expired.acceptUrl),
        name: "Expired",
        password,
      }),
    ).rejects.toMatchObject({ status: 410 });
    expect(await identityRepository.findUserByEmail(expiredEmail)).toBeNull();
    const revoked = await createInvitation(a, {
      email: `revoked-${run}@example.test`,
    });
    await revokeInvitation(a, revoked.id);
    await expect(
      getInvitationPreview(token(revoked.acceptUrl)),
    ).rejects.toMatchObject({ status: 410 });
  });
  it("enforces invite email identity and single-use acceptance under concurrency", async () => {
    const invite = await createInvitation(a, { email: emailB });
    const raw = token(invite.acceptUrl);
    await expect(acceptInvitation(a.userId, raw)).rejects.toMatchObject({
      status: 403,
    });
    const attempts = await Promise.allSettled([
      acceptInvitation(b.userId, raw),
      acceptInvitation(b.userId, raw),
    ]);
    expect(
      attempts.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      await getPrisma().membership.count({
        where: { organizationId: a.organizationId, userId: b.userId },
      }),
    ).toBe(1);
    expect(await validateOrganizationSwitch(b.userId, a.organizationId)).toBe(
      a.organizationId,
    );
    await expect(
      validateOrganizationSwitch(a.userId, b.organizationId),
    ).rejects.toMatchObject({ status: 403 });
  });
});
