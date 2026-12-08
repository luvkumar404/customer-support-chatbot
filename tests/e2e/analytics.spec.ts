import { appOrigin } from "../helpers/browser-origins";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { getPrisma } from "../../src/lib/prisma";
const email = `analytics-${randomUUID()}@example.test`;
const password = "analytics browser test password 2026";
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
test("owner sees worker analytics, date validation, and locally served interactive API docs", async ({
  page,
}) => {
  expect(
    (
      await page.request.post("/api/auth/register", {
        headers: { origin: appOrigin },
        data: {
          email,
          password,
          name: "Analytics Owner",
          organizationName: "Analytics Browser",
        },
      })
    ).status(),
  ).toBe(201);
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole("link", { name: "Analytics", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Daily customer conversations" }),
  ).toBeVisible({ timeout: 30000 });
  await expect(
    page.getByText("No completed generations in this range."),
  ).toBeVisible();
  await page.getByLabel("From (UTC)").fill("2026-03-01");
  await page.getByLabel("To (UTC)").fill("2026-01-01");
  await page.getByRole("button", { name: "Apply dates" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Choose up to 366 days" }),
  ).toBeVisible();
  await page.goto("/api/docs");
  await expect(
    page.getByRole("heading", { name: "Customer Support API", exact: false }),
  ).toBeVisible();
  await expect(
    page
      .locator(".opblock-summary-path")
      .filter({ hasText: "/api/widget/csat" }),
  ).toBeVisible();
  const spec = await page.request.get("/api/docs/openapi.json");
  expect(spec.status()).toBe(200);
  expect((await spec.json()).openapi).toBe("3.1.0");
  expect((await page.request.get("/api/docs/assets/unknown.js")).status()).toBe(
    404,
  );
});
