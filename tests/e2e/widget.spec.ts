import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { getPrisma } from "../../src/lib/prisma";
import { getStorage } from "../../src/server/providers/storage/s3";
import {
  appOrigin,
  widgetOrigin as hostOrigin,
  deniedWidgetOrigin,
} from "../helpers/browser-origins";
const email = `widget-${randomUUID()}@example.test`;
const password = "widget browser test passphrase 2026";
test.afterAll(async () => {
  const db = getPrisma();
  const user = await db.user.findUnique({
    where: { email },
    include: { memberships: true },
  });
  if (user) {
    const ids = user.memberships.map((m) => m.organizationId);
    for (const source of await db.knowledgeSource.findMany({
      where: { organizationId: { in: ids } },
    }))
      await getStorage().delete(source.s3Key);
    await db.organization.deleteMany({ where: { id: { in: ids } } });
    await db.user.delete({ where: { id: user.id } });
  }
  getStorage().close();
  await db.$disconnect();
});
test("plain HTML snippet supports cited chat, returning visitors, appearance, origins, and 429 responses", async ({
  page,
  browser,
}) => {
  test.setTimeout(180000);
  expect(
    (
      await page.request.post("/api/auth/register", {
        headers: { origin: appOrigin },
        data: {
          email,
          name: "Widget Owner",
          password,
          organizationName: "Widget Browser",
        },
      })
    ).status(),
  ).toBe(201);
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("link", { name: "Website widget", exact: true }).click();
  await page.getByLabel("Enable website widget").check();
  await page.getByLabel("Allowed website origins").fill(hostOrigin);
  await page.getByLabel("Widget title", { exact: true }).fill("Acme support");
  await page
    .getByLabel("Welcome message")
    .fill("Welcome to Acme. Ask about returns.");
  await page.getByLabel("Launcher position").selectOption("left");
  await page.getByRole("button", { name: "Save widget settings" }).click();
  await expect(page.getByRole("status")).toHaveText("Widget settings saved.");
  const settings = await (
    await page.request.get("/api/widget/settings")
  ).json();
  const key = settings.key;
  await expect(page.getByLabel("Embed snippet")).toHaveValue(
    `<script src="${appOrigin}/widget.js" data-key="${key}" async></script>`,
  );
  const question = "Refunds are available within 30 days.";
  const source = await (
    await page.request.post("/api/knowledge-base", {
      headers: { origin: appOrigin },
      data: { title: "Refund policy", text: question },
    })
  ).json();
  await expect
    .poll(
      async () =>
        (
          await getPrisma().knowledgeSource.findUnique({
            where: { id: source.id },
          })
        )?.status,
      { timeout: 45000 },
    )
    .toBe("READY");
  const context = await browser.newContext();
  const customer = await context.newPage();
  try {
    await customer.goto(`${hostOrigin}/?key=${key}`);
    await expect(
      customer.getByRole("heading", { name: "A separate website" }),
    ).toBeVisible();
    const launcher = customer.getByRole("button", {
      name: "Open support chat",
    });
    await launcher.click();
    const frame = customer.frameLocator("iframe");
    await expect(
      frame.getByRole("heading", { name: "Acme support" }),
    ).toBeVisible();
    await expect(
      frame.getByText("Welcome to Acme. Ask about returns."),
    ).toBeVisible();
    await expect(frame.getByLabel("Your question")).toBeEnabled();
    expect(
      await customer
        .getByRole("button", { name: "Close support chat" })
        .evaluate((el) => getComputedStyle(el).left),
    ).toBe("20px");
    await frame.getByLabel("Your question").fill(question);
    await frame.getByRole("button", { name: "Send question" }).click();
    await expect(frame.getByRole("log")).toContainText("30 days. [1]");
    await expect(
      frame.getByText("[1] Refund policy", { exact: true }),
    ).toBeVisible();
    await expect(frame.getByLabel("Your question")).toBeEnabled();
    const storageKey = `relay:widget:${appOrigin}:${key}`;
    const saved = await customer.evaluate(
      (name) => JSON.parse(localStorage.getItem(name)!),
      storageKey,
    );
    expect(saved.token).toBeTruthy();
    expect(saved.conversationId).toBeTruthy();
    await frame.getByRole("button", { name: "Close support chat" }).click();
    await expect(customer.locator("iframe")).toBeHidden();
    await customer.reload();
    await customer.getByRole("button", { name: "Open support chat" }).click();
    await expect(frame.getByRole("log")).toContainText("30 days. [1]");
    await frame.getByRole("button", { name: "New chat", exact: true }).click();
    await frame.getByLabel("Your question").fill(question);
    await frame.getByRole("button", { name: "Send question" }).click();
    await expect(frame.getByRole("log")).toContainText("30 days. [1]");
    await expect(frame.getByLabel("Your question")).toBeEnabled();
    const limited = await customer.request.post(
      `${appOrigin}/api/widget/chat`,
      {
        headers: { origin: appOrigin, Authorization: `Bearer ${saved.token}` },
        data: { question },
      },
    );
    expect(limited.status()).toBe(429);
    expect(Number(limited.headers()["retry-after"])).toBeGreaterThan(0);
    expect(
      (
        await customer.request.post(`${appOrigin}/api/widget/session`, {
          headers: { origin: appOrigin },
          data: { key, parentOrigin: "https://denied.example" },
        })
      ).status(),
    ).toBe(403);
    expect(
      (
        await customer.request.post(`${appOrigin}/api/widget/chat`, {
          headers: {
            origin: "https://denied.example",
            Authorization: `Bearer ${saved.token}`,
          },
          data: { question },
        })
      ).status(),
    ).toBe(403);
    const csp = await customer.request.get(
      `${appOrigin}/widget?key=${key}&parentOrigin=${encodeURIComponent(hostOrigin)}`,
    );
    expect(csp.headers()["content-security-policy"]).toContain(
      `frame-ancestors ${hostOrigin};`,
    );
    const denied = await context.newPage();
    await denied.goto(`${deniedWidgetOrigin}/?key=${key}`);
    await denied.getByRole("button", { name: "Open support chat" }).click();
    await expect(
      denied
        .frameLocator("iframe")
        .getByRole("alert")
        .filter({ hasText: "unavailable on this website" }),
    ).toContainText("unavailable on this website");
    await denied.close();
    // Live settings changes must revoke already-issued customer sessions.
    expect(
      (
        await page.request.patch("/api/widget/settings", {
          headers: { origin: appOrigin },
          data: { ...settings.settings, enabled: false },
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await customer.request.post(`${appOrigin}/api/widget/history`, {
          headers: {
            origin: appOrigin,
            Authorization: `Bearer ${saved.token}`,
          },
          data: { conversationId: saved.conversationId },
        })
      ).status(),
    ).toBe(403);
  } finally {
    await context.close();
  }
});
