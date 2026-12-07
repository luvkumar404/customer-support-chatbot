import "dotenv/config";
import { spawn } from "node:child_process";
import { startEmbeddingFixture } from "./embedding-fixture.mjs";

const fixture = await startEmbeddingFixture();
const env = {
  ...process.env,
  OPENAI_API_KEY: "test-only-fixture-key",
  OPENAI_BASE_URL: fixture.url,
  QUEUE_PREFIX: `relay-e2e-${process.pid}`,
  WORKER_PORT: "3102",
  WORKER_CONCURRENCY: "2",
  SMTP_URL: "",
  EMAIL_FROM: "",
  AUTH_URL: "http://127.0.0.1:3100",
  PORT: "3100",
  HOSTNAME: "127.0.0.1",
};
const worker = spawn(
  process.execPath,
  ["--import", "tsx", "src/server/workers/index.ts"],
  { env, stdio: "inherit", windowsHide: true },
);
const app = spawn(process.execPath, ["scripts/start.mjs"], {
  env,
  stdio: "inherit",
  windowsHide: true,
});
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  app.kill("SIGTERM");
  worker.kill("SIGTERM");
  await fixture.close();
}
for (const child of [worker, app]) {
  child.on("error", () => {
    process.stderr.write("E2E application process failed.\n");
    void stop().finally(() => process.exit(1));
  });
  child.on("exit", (code) => {
    if (!stopping) void stop().finally(() => process.exit(code || 1));
  });
}
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());
