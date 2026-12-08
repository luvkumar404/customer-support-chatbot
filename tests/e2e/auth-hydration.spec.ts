import { expect, test } from "@playwright/test";
test("credential forms use POST and keep submission disabled before hydration", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    for (const [path, button] of [
      ["/login", "Sign in"],
      ["/register", "Create your workspace"],
    ]) {
      await page.goto(`http://127.0.0.1:3100${path}`);
      await expect(page.locator("form")).toHaveAttribute("method", "post");
      await expect(
        page.getByRole("button", { name: button, exact: true }),
      ).toBeDisabled();
    }
  } finally {
    await context.close();
  }
});
