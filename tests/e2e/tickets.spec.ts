import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { getPrisma } from "../../src/lib/prisma";
import { defaultWidgetSettings } from "../../src/schemas/widget";
import { appOrigin as origin } from "../helpers/browser-origins";
import { widgetOrigin as host } from "../helpers/browser-origins";
const email = `tickets-${randomUUID()}@example.test`;
const password = "ticket browser test password 2026";
test.afterAll(async () => {
  const db = getPrisma();
  const user = await db.user.findUnique({
    where: { email },
    include: { memberships: true },
  });
  if (user) {
    await db.organization.deleteMany({
      where: { id: { in: user.memberships.map((m) => m.organizationId) } },
    });
    await db.user.delete({ where: { id: user.id } });
  }
  await db.$disconnect();
});
test("offline widget request becomes a private, auditable ticket an agent can resolve", async ({
  page,
  browser,
}) => {
  test.setTimeout(180000);
  expect(
    (
      await page.request.post("/api/auth/register", {
        headers: { origin },
        data: {
          email,
          name: "Ticket Owner",
          password,
          organizationName: "Ticket Browser",
        },
      })
    ).status(),
  ).toBe(201);
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const config = await page.request.patch("/api/widget/settings", {
    maxRetries: 1,
    headers: { origin },
    data: { ...defaultWidgetSettings, enabled: true, allowedOrigins: [host] },
  });
  expect(config.status()).toBe(200);
  const key = (await config.json()).key;
  await page.getByRole("link", { name: "Tickets", exact: true }).click();
  const context = await browser.newContext();
  const customer = await context.newPage();
  try {
    await customer.goto(`${host}/?key=${key}`);
    await customer.getByRole("button", { name: "Open support chat" }).click();
    const frame = customer.frameLocator("iframe");
    await expect(
      frame.getByRole("button", { name: "Talk to a human" }),
    ).toBeEnabled();
    await frame.getByRole("button", { name: "Talk to a human" }).click();
    await expect(
      frame.getByText("Waiting for an available agent", { exact: true }),
    ).toBeVisible();
    await frame.getByRole("button", { name: "Leave contact details" }).click();
    await frame
      .getByLabel("Your name", { exact: true })
      .fill("Customer Example");
    await frame.getByLabel("Contact email").fill("customer@example.test");
    await frame
      .getByLabel("Follow-up message")
      .fill("I was charged twice for my renewal.");
    await frame.getByRole("button", { name: "Save contact details" }).click();
    await expect(
      frame
        .getByRole("status")
        .filter({ hasText: "Your follow-up request is saved" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Apply filters" }).click();
    await page
      .getByRole("link", {
        name: "Customer waiting for human support",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("link", { name: "customer@example.test", exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("Ticket activity")).toContainText(
      "I was charged twice for my renewal.",
    );
    const id = page.url().split("/").at(-1)!;
    await page
      .getByLabel("Subject", { exact: true })
      .fill("Duplicate renewal charge");
    await page
      .getByLabel("Ticket status", { exact: true })
      .selectOption("PENDING");
    await page
      .getByLabel("Ticket priority", { exact: true })
      .selectOption("HIGH");
    await page
      .getByLabel("Ticket assignee", { exact: true })
      .selectOption({ label: "Ticket Owner" });
    await page
      .getByRole("button", { name: "Save ticket", exact: true })
      .click();
    await expect(page.getByRole("status")).toHaveText("Ticket updated.");
    const secret = "INTERNAL ONLY: investigate duplicate capture before refund";
    await page.getByLabel("Internal note", { exact: true }).fill(secret);
    await page
      .getByRole("button", { name: "Add internal note", exact: true })
      .click();
    await expect(page.getByRole("status")).toHaveText("Internal note added.");
    await expect(page.getByLabel("Ticket activity")).toContainText(secret);
    const token = await customer.evaluate(
      (storageKey) => JSON.parse(localStorage.getItem(storageKey)!).token,
      `relay:widget:${origin}:${key}`,
    );
    const ticket = await (await page.request.get(`/api/tickets/${id}`)).json();
    const convId = ticket.conversationId;
    const publicHistory = await customer.request.post(
      `${origin}/api/widget/history`,
      {
        headers: { origin, Authorization: `Bearer ${token}` },
        data: { conversationId: convId },
      },
    );
    expect(await publicHistory.text()).not.toContain(secret);
    expect(
      (
        await customer.request.get(`${origin}/api/tickets/${id}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).status(),
    ).toBe(401);
    expect(
      (
        await page.request.patch(`/api/tickets/${id}`, {
          headers: { origin },
          data: { version: ticket.version, status: "RESOLVED" },
        })
      ).status(),
    ).toBe(200);
    await page
      .getByLabel("Ticket priority", { exact: true })
      .selectOption("URGENT");
    await page
      .getByRole("button", { name: "Save ticket", exact: true })
      .click();
    await expect(
      page.getByRole("alert").filter({ hasText: "This ticket changed" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Reload ticket", exact: true })
      .click();
    await expect(page.getByLabel("Ticket status", { exact: true })).toHaveValue(
      "RESOLVED",
    );
    await page
      .getByLabel("Ticket priority", { exact: true })
      .selectOption("URGENT");
    await page
      .getByRole("button", { name: "Save ticket", exact: true })
      .click();
    await expect(page.getByRole("status")).toHaveText("Ticket updated.");
    await page.reload();
    await expect(page.getByLabel("Ticket status", { exact: true })).toHaveValue(
      "RESOLVED",
    );
    await expect(page.getByLabel("Ticket activity")).toContainText(secret);
    await page
      .getByRole("link", { name: "Open in inbox", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: `Conversation ${convId.slice(-6)}`,
        exact: true,
      }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Open ticket", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/dashboard/tickets/${id}$`));
    await page.getByRole("link", { name: "All tickets", exact: true }).click();
    await page.getByLabel("Search tickets").fill("renewal");
    await page.getByLabel("Status filter").selectOption("RESOLVED");
    await page.getByLabel("Priority filter").selectOption("URGENT");
    await page.getByLabel("Assignee filter").selectOption("me");
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(
      page.getByRole("link", { name: "Duplicate renewal charge", exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: "New ticket", exact: true }).click();
    await page
      .getByLabel("Subject", { exact: true })
      .fill("Manual billing check");
    await page
      .getByLabel("Initial internal note")
      .fill("Manual investigation context");
    await page
      .getByRole("button", { name: "Create ticket", exact: true })
      .click();
    await expect(page.getByLabel("Ticket activity")).toContainText(
      "Manual investigation context",
    );
  } finally {
    await context.close();
  }
});
