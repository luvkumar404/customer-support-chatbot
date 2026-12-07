import { expect, test } from "@playwright/test";

test("foundation page shows real infrastructure health", async ({
  page,
  request,
}) => {
  await page.goto("/setup");
  await expect(
    page.getByRole("heading", { name: "Great support starts here." }),
  ).toBeVisible();
  const response = await request.get("/api/health");
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({
    status: "ok",
    checks: { database: "up", redis: "up" },
  });
  await expect(page.getByText("Connected", { exact: true })).toHaveCount(2);
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(
    page.getByText("All foundation services are healthy."),
  ).toBeVisible();
});
