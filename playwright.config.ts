import { defineConfig, devices } from "@playwright/test";
import "dotenv/config";
import { testDatabaseUrl } from "./tests/helpers/test-database.mjs";
import { appOrigin } from "./tests/helpers/browser-origins";
process.env.DATABASE_URL = testDatabaseUrl();

const baseURL = appOrigin;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  expect: { timeout: 20000 },
  workers: 2,
  use: {
    baseURL,
    trace: "retain-on-failure",
    actionTimeout: 20000,
    ignoreHTTPSErrors: process.env.E2E_DEPLOYED === "1",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer:
    process.env.E2E_DEPLOYED === "1"
      ? undefined
      : {
          command: "node tests/helpers/e2e-server.mjs",
          url: baseURL,
          env: { AUTH_URL: baseURL, SMTP_URL: "", EMAIL_FROM: "" },
          reuseExistingServer: false,
          timeout: 120000,
        },
});
