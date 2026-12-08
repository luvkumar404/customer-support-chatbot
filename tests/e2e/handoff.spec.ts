import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { getPrisma } from "../../src/lib/prisma";
import { defaultWidgetSettings } from "../../src/schemas/widget";
import { appOrigin as origin } from "../helpers/browser-origins";
import { widgetOrigin as host } from "../helpers/browser-origins";
const email = `handoff-${randomUUID()}@example.test`;
const password = "handoff browser test password 2026";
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
test("customer requests a human, an online agent replies, history reloads, and the agent returns to AI or closes", async ({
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
          name: "Handoff Owner",
          password,
          organizationName: "Handoff Browser",
        },
      })
    ).status(),
  ).toBe(201);
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const settings = await page.request.patch("/api/widget/settings", {
    maxRetries: 1,
    headers: { origin },
    data: { ...defaultWidgetSettings, enabled: true, allowedOrigins: [host] },
  });
  expect(settings.status()).toBe(200);
  const key = (await settings.json()).key;
  await page.getByRole("link", { name: "Conversations", exact: true }).click();
  await expect(
    page.getByText("Live updates connected", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Availability", { exact: true }).selectOption("ONLINE");
  await page.getByLabel("Maximum conversations").fill("1");
  await page.getByRole("button", { name: "Save availability" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Available for conversations.",
  );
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
      frame.getByText("Connected to a support agent", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: /^Conversation / })
      .first()
      .click();
    await expect(page.getByLabel("Your reply")).toBeEnabled();
    await frame.getByLabel("Your question").fill("I need help with my order.");
    await frame.getByRole("button", { name: "Send question" }).click();
    await expect(page.getByRole("log")).toContainText(
      "I need help with my order.",
    );
    await page.getByLabel("Your reply").fill("I can help with that order.");
    await expect(
      frame.getByText("Support agent is typing...", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Send reply" }).click();
    await expect(frame.getByRole("log")).toContainText(
      "I can help with that order.",
    );
    await customer.reload();
    await customer.getByRole("button", { name: "Open support chat" }).click();
    await expect(frame.getByRole("log")).toContainText(
      "I can help with that order.",
    );
    await expect(
      frame.getByText("Connected to a support agent", { exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByText("Live updates connected", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: /^Conversation / })
      .first()
      .click();
    await expect(page.getByRole("log")).toContainText(
      "I can help with that order.",
    );
    await expect(
      page.getByRole("button", { name: "Return to AI" }),
    ).toBeEnabled();
    await page.getByRole("button", { name: "Return to AI" }).click();
    await expect(
      frame.getByRole("button", { name: "Talk to a human" }),
    ).toBeVisible();
    await frame.getByRole("button", { name: "Talk to a human" }).click();
    await expect(
      page.getByRole("button", { name: "Close conversation", exact: true }),
    ).toBeEnabled();
    await page
      .getByRole("button", { name: "Close conversation", exact: true })
      .click();
    await expect(
      frame.getByText("Conversation closed", { exact: true }),
    ).toBeVisible();
    await expect(frame.getByLabel("Your question")).toBeDisabled();
    await frame
      .getByLabel("How was your support experience?")
      .selectOption("4");
    await frame.getByLabel("Comment (optional)").fill("The agent helped me.");
    await frame.getByRole("button", { name: "Send feedback" }).click();
    await expect(frame.getByText("Thank you for your feedback.")).toBeVisible();
    await customer.reload();
    await customer.getByRole("button", { name: "Open support chat" }).click();
    await expect(frame.getByText("Thank you for your feedback.")).toBeVisible();
    await page
      .getByLabel("Availability", { exact: true })
      .selectOption("OFFLINE");
    await page.getByRole("button", { name: "Save availability" }).click();
    await expect(page.getByRole("status")).toHaveText("You are offline.");
    await frame.getByRole("button", { name: "New chat", exact: true }).click();
    await frame.getByRole("button", { name: "Talk to a human" }).click();
    await expect(
      frame.getByText("Waiting for an available agent", { exact: true }),
    ).toBeVisible();
    const data = await (await page.request.get("/api/conversations")).json();
    const waiting = data.conversations.find(
      (c: { status: string }) => c.status === "WAITING_HUMAN",
    );
    expect(waiting.ticketId).toBeTruthy();
  } finally {
    await context.close();
  }
});
