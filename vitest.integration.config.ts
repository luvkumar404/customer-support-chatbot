import "dotenv/config";
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
import { testDatabaseUrl } from "./tests/helpers/test-database.mjs";
process.env.DATABASE_URL = testDatabaseUrl();
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    env: {
      SMTP_URL: "",
      EMAIL_FROM: "",
      AUTH_SECRET: "integration-test-only-secret-12345678901234567890",
      AUTH_URL: "http://localhost:3000",
    },
    include: ["tests/integration/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 60000,
    hookTimeout: 20000,
  },
});
