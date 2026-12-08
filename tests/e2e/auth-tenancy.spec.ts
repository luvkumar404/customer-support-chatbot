import { randomUUID } from "node:crypto";
import {
  expect,
  test,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import { getPrisma } from "../../src/lib/prisma";

const password = "playwright test passphrase 2026";
const emails: string[] = [];
import { appOrigin as origin } from "../helpers/browser-origins";
const uniqueEmail = (prefix: string) => {
  const email = `${prefix}-${randomUUID()}@example.test`;
  emails.push(email);
  return email;
};
const jsonHeaders = { origin };

async function createAccount(
  request: APIRequestContext,
  email: string,
  organizationName: string,
) {
  const response = await request.post("/api/auth/register", {
    headers: jsonHeaders,
    data: { name: "Test Owner", email, password, organizationName },
  });
  expect(response.status()).toBe(201);
}
async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}
async function current(request: APIRequestContext) {
  const response = await request.get("/api/auth/session");
  expect(response.ok()).toBe(true);
  return response.json();
}

test.afterAll(async () => {
  const db = getPrisma();
  const users = await db.user.findMany({
    where: { email: { in: emails } },
    select: {
      id: true,
      memberships: {
        where: { role: "OWNER" },
        select: { organizationId: true },
      },
    },
  });
  await db.organization.deleteMany({
    where: {
      id: {
        in: users.flatMap((user) =>
          user.memberships.map((member) => member.organizationId),
        ),
      },
    },
  });
  await db.user.deleteMany({
    where: { id: { in: users.map((user) => user.id) } },
  });
  await db.$disconnect();
});

test("register, edit settings, reject invalid login, and sign out", async ({
  page,
}) => {
  test.setTimeout(120000);
  const email = uniqueEmail("signup");
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole("link", { name: "Create a workspace" }).click();
  await page.getByLabel("Full name").fill("Alex Morgan");
  await page.getByLabel("Organization name").fill("Browser Test Workspace");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create your workspace" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const session = await current(page.request);
  expect(session.organization.role).toBe("OWNER");
  expect(JSON.stringify(session)).not.toContain("passwordHash");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByLabel("Organization name").fill("Updated Browser Workspace");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Workspace settings saved.",
  );
  expect(
    (await (await page.request.get("/api/organizations/current")).json()).name,
  ).toBe("Updated Browser Workspace");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get("/api/agents")).status()).toBe(401);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("incorrect password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Email or password is incorrect" }),
  ).toBeVisible();
  await login(page, email);
});

test("two organizations stay isolated; live role changes and removal gate APIs and pages", async ({
  browser,
}) => {
  test.setTimeout(180000);
  const ownerContext = await browser.newContext({ baseURL: origin });
  const otherContext = await browser.newContext({ baseURL: origin });
  const agentContext = await browser.newContext({ baseURL: origin });
  try {
    const ownerPage = await ownerContext.newPage();
    const otherPage = await otherContext.newPage();
    const agentPage = await agentContext.newPage();
    const ownerEmail = uniqueEmail("owner");
    const otherEmail = uniqueEmail("other");
    const agentEmail = uniqueEmail("agent");
    await createAccount(ownerContext.request, ownerEmail, "Tenant Alpha");
    await createAccount(otherContext.request, otherEmail, "Tenant Beta");
    await login(ownerPage, ownerEmail);
    await login(otherPage, otherEmail);
    const a = await current(ownerContext.request);
    const b = await current(otherContext.request);
    const otherMembers = await (
      await otherContext.request.get("/api/agents")
    ).json();
    expect(otherMembers).toHaveLength(1);
    expect(otherMembers[0].user.email).toBe(otherEmail);
    expect(
      (
        await ownerContext.request.patch(
          `/api/agents/${b.organization.membershipId}`,
          { headers: jsonHeaders, data: { role: "ADMIN" } },
        )
      ).status(),
    ).toBe(404);
    expect(
      (
        await ownerContext.request.delete(
          `/api/agents/${b.organization.membershipId}`,
          { headers: jsonHeaders },
        )
      ).status(),
    ).toBe(404);
    expect(
      (
        await ownerContext.request.patch("/api/organizations/current", {
          headers: jsonHeaders,
          data: { name: "Hijacked", organizationId: b.organization.id },
        })
      ).status(),
    ).toBe(400);
    expect(
      (
        await ownerContext.request.post("/api/organizations/switch", {
          headers: jsonHeaders,
          data: { organizationId: b.organization.id },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await ownerContext.request.patch("/api/organizations/current", {
          headers: { origin: "https://attacker.example" },
          data: { name: "Hijacked" },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await (
          await ownerContext.request.get(
            `/api/organizations/current?organizationId=${b.organization.id}`,
          )
        ).json()
      ).id,
    ).toBe(a.organization.id);
    await ownerPage.getByRole("link", { name: "Team", exact: true }).click();
    await ownerPage.getByLabel("Teammate’s email").fill(agentEmail);
    await ownerPage.getByRole("button", { name: "Create invitation" }).click();
    const link = ownerPage.getByRole("textbox", {
      name: "Invitation link",
      exact: true,
    });
    await expect(link).toBeVisible();
    const url = await link.inputValue();
    await agentPage.goto(url);
    await agentPage.getByLabel("Full name").fill("Taylor Agent");
    await agentPage.getByLabel("Password", { exact: true }).fill(password);
    await agentPage
      .getByRole("button", { name: "Create account & join" })
      .click();
    await expect(agentPage).toHaveURL(/\/dashboard$/);
    const agent = await current(agentContext.request);
    expect(agent.organization.role).toBe("AGENT");
    expect((await agentContext.request.get("/api/agents")).status()).toBe(403);
    expect(
      (await agentContext.request.get("/api/knowledge-base")).status(),
    ).toBe(403);
    expect((await agentContext.request.get("/api/invitations")).status()).toBe(
      403,
    );
    expect(
      (
        await agentContext.request.patch("/api/organizations/current", {
          headers: jsonHeaders,
          data: { name: "Denied" },
        })
      ).status(),
    ).toBe(403);
    await agentPage.goto("/dashboard/settings");
    await expect(
      agentPage.getByRole("heading", { name: "Access restricted" }),
    ).toBeVisible();
    await ownerPage.reload();
    const memberRow = ownerPage
      .getByRole("row")
      .filter({ hasText: agentEmail });
    await memberRow.getByRole("combobox").selectOption("ADMIN");
    await expect(ownerPage.getByRole("status")).toHaveText(
      "Team member role updated.",
    );
    // The same cookie must pick up the new role without reauthentication.
    expect((await current(agentContext.request)).organization.role).toBe(
      "ADMIN",
    );
    await agentPage.goto("/dashboard/settings");
    await expect(
      agentPage.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();
    expect(
      (
        await agentContext.request.patch(
          `/api/agents/${a.organization.membershipId}`,
          { headers: jsonHeaders, data: { role: "AGENT" } },
        )
      ).status(),
    ).toBe(403);
    expect(
      (
        await ownerContext.request.delete(
          `/api/agents/${agent.organization.membershipId}`,
          { headers: jsonHeaders },
        )
      ).status(),
    ).toBe(200);
    expect((await agentContext.request.get("/api/agents")).status()).toBe(401);
    await agentPage.goto("/dashboard");
    await expect(agentPage).toHaveURL(/\/login$/);
    expect((await current(otherContext.request)).organization.role).toBe(
      "OWNER",
    );
    expect(
      (
        await (
          await otherContext.request.get("/api/organizations/current")
        ).json()
      ).name,
    ).toBe("Tenant Beta");
  } finally {
    await Promise.all([
      ownerContext.close(),
      otherContext.close(),
      agentContext.close(),
    ]);
  }
});

test("existing users accept invitations and switch only between their own memberships", async ({
  browser,
}) => {
  test.setTimeout(120000);
  const first = await browser.newContext({ baseURL: origin });
  const second = await browser.newContext({ baseURL: origin });
  try {
    const emailA = uniqueEmail("switch-a");
    const emailB = uniqueEmail("switch-b");
    await createAccount(first.request, emailA, "Shared Workspace");
    await createAccount(second.request, emailB, "Original Workspace");
    const pageA = await first.newPage();
    const pageB = await second.newPage();
    await login(pageA, emailA);
    await login(pageB, emailB);
    const a = await current(first.request);
    const b = await current(second.request);
    const response = await first.request.post("/api/invitations", {
      headers: jsonHeaders,
      data: { email: emailB },
    });
    expect(response.status()).toBe(201);
    const invite = await response.json();
    await pageB.goto(invite.acceptUrl);
    await pageB
      .getByRole("button", { name: "Join this team", exact: true })
      .click();
    await expect(pageB).toHaveURL(/\/dashboard$/);
    expect((await current(second.request)).organization.id).toBe(
      a.organization.id,
    );
    expect((await current(second.request)).organization.role).toBe("AGENT");
    await pageB
      .getByRole("combobox", { name: "Switch workspace" })
      .selectOption(b.organization.id);
    await expect
      .poll(async () => (await current(second.request)).organization.id)
      .toBe(b.organization.id);
    expect((await current(second.request)).organization.role).toBe("OWNER");
    // Calling Auth.js's public session update cannot forge a tenant or privilege.
    const csrf = await (await first.request.get("/api/auth/csrf")).json();
    await first.request.post("/api/auth/session", {
      headers: { origin },
      data: {
        csrfToken: csrf.csrfToken,
        data: { user: { organizationId: b.organization.id, role: "OWNER" } },
      },
    });
    expect((await current(first.request)).organization.id).toBe(
      a.organization.id,
    );
    expect(
      (
        await second.request.post("/api/invitations/accept", {
          headers: jsonHeaders,
          data: { token: new URL(invite.acceptUrl).pathname.split("/").at(-1) },
        })
      ).status(),
    ).toBe(410);
  } finally {
    await Promise.all([first.close(), second.close()]);
  }
});
