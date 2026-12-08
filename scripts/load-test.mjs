import { performance } from "node:perf_hooks";
import { randomUUID } from "node:crypto";
import { request } from "@playwright/test";
import { io } from "socket.io-client";

const app = process.env.E2E_APP_ORIGIN;
const host = process.env.E2E_WIDGET_ORIGIN;
if (
  process.env.E2E_DEPLOYED !== "1" ||
  app !== "https://nginx:8080" ||
  host !== "https://fixtures:3200"
)
  throw new Error("Run this test inside the disposable release gate.");
const concurrency = Number(process.env.LOAD_CONCURRENCY ?? 8);
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 24)
  throw new Error("LOAD_CONCURRENCY must be between 1 and 24.");
const deadline = 30000;
const password = randomUUID();

async function checked(response, label) {
  if (!response.ok()) throw new Error(`${label}: HTTP ${response.status()}`);
  return response.json();
}
async function setup() {
  const api = await request.newContext({
    baseURL: app,
    extraHTTPHeaders: { origin: app },
    timeout: deadline,
  });
  const email = `${randomUUID()}@example.test`;
  try {
    await checked(
      await api.post("/api/auth/register", {
        data: {
          name: "Load Test",
          email,
          password,
          organizationName: "Load Test",
        },
      }),
      "register",
    );
    const { csrfToken } = await checked(
      await api.get("/api/auth/csrf"),
      "csrf",
    );
    await api.post("/api/auth/callback/credentials", {
      form: { csrfToken, email, password, callbackUrl: app },
      maxRedirects: 0,
    });
    const { key } = await checked(
      await api.patch("/api/widget/settings", {
        data: {
          enabled: true,
          allowedOrigins: [host],
          title: "Load Test",
          welcomeMessage: "Welcome",
          brandColor: "#235b49",
          position: "right",
        },
      }),
      "widget setup",
    );
    await checked(
      await api.post("/api/knowledge-base", {
        data: {
          title: "Returns",
          text: "Returns are available for 30 days. Contact support with your order number.",
        },
      }),
      "knowledge setup",
    );
    const end = Date.now() + 60000;
    while (Date.now() < end) {
      const data = await checked(
        await api.get("/api/knowledge-base"),
        "knowledge status",
      );
      const sources = Array.isArray(data) ? data : data.sources;
      if (sources.some((s) => s.status === "READY")) return key;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error("Fixture document did not become ready.");
  } finally {
    await api.dispose();
  }
}
async function visitor(key) {
  async function post(path, body, token) {
    const response = await fetch(`${app}/api/widget/${path}`, {
      method: "POST",
      headers: {
        origin: app,
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(deadline),
    });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return response;
  }
  const { token } = await (
    await post("session", { key, parentOrigin: host })
  ).json();
  const live = await (await post("realtime", {}, token)).json();
  const socketStart = performance.now();
  const socket = io(live.url, {
    transports: ["websocket"],
    auth: { kind: "customer", token: live.token },
    extraHeaders: { Origin: app },
    reconnection: false,
    timeout: deadline,
  });
  try {
    await new Promise((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("connect_error", reject);
    });
    const socketMs = performance.now() - socketStart;
    const question =
      "Returns are available for 30 days. Contact support with your order number.";
    const started = performance.now();
    const response = await post("chat", { question }, token);
    let buffer = "",
      firstMs,
      done = false,
      conversationId;
    for await (const chunk of response.body.pipeThrough(
      new TextDecoderStream(),
    )) {
      buffer += chunk;
      const frames = buffer.split("\n\n");
      buffer = frames.pop();
      for (const frame of frames) {
        if (!frame.startsWith("data: ")) continue;
        const event = JSON.parse(frame.slice(6));
        if (event.type === "meta") conversationId = event.conversationId;
        if (event.type === "delta" && firstMs == null)
          firstMs = performance.now() - started;
        if (event.type === "error") throw new Error("Chat emitted an error.");
        if (event.type === "done") done = true;
      }
    }
    if (!done || firstMs == null || !conversationId)
      throw new Error("Incomplete SSE response.");
    const ackStart = performance.now();
    const ack = await socket
      .timeout(deadline)
      .emitWithAck("conversation:join", { conversationId });
    if (!ack.ok) throw new Error("Socket conversation join was rejected.");
    return {
      firstMs,
      totalMs: performance.now() - started,
      socketMs,
      ackMs: performance.now() - ackStart,
    };
  } finally {
    socket.disconnect();
  }
}
// Each workspace stays within its own public widget rate budget.
const keys = [];
for (let i = 0; i < concurrency; i++) keys.push(await setup());
const results = await Promise.allSettled(keys.map(visitor));
const samples = results
  .filter((r) => r.status === "fulfilled")
  .map((r) => r.value);
const p95 = (key) => {
  const values = samples.map((sample) => sample[key]).sort((a, b) => a - b);
  return values.length
    ? Math.round(values[Math.ceil(values.length * 0.95) - 1])
    : null;
};
console.log(
  JSON.stringify({
    concurrency,
    passed: samples.length,
    failed: results.length - samples.length,
    firstDeltaP95Ms: p95("firstMs"),
    totalStreamP95Ms: p95("totalMs"),
    socketConnectP95Ms: p95("socketMs"),
    socketJoinP95Ms: p95("ackMs"),
  }),
);
for (const result of results)
  if (result.status === "rejected") console.error(result.reason.message);
if (samples.length !== results.length) process.exitCode = 1;
