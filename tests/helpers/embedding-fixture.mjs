// Deterministic embeddings are ONLY a test fixture. Production always uses OpenAI.
import { createServer } from "node:http";
import { createHash } from "node:crypto";

export async function startEmbeddingFixture(
  extraHandler,
  { port = 0, host = "127.0.0.1" } = {},
) {
  const seenFailures = new Set();
  let requests = 0;
  const server = createServer(async (request, response) => {
    if (request.method !== "POST" || request.url !== "/v1/embeddings") {
      if (extraHandler) return extraHandler(request, response);
      response.writeHead(404).end();
      return;
    }
    try {
      let body = "";
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 2_000_000) throw new Error("Fixture body limit");
      }
      const data = JSON.parse(body);
      if (!Array.isArray(data.input) || data.dimensions !== 1536) {
        response.writeHead(400).end();
        return;
      }
      requests++;
      const once = data.input.find((text) =>
        text.includes("TEST_PROVIDER_TRANSIENT_ONCE"),
      );
      if (
        data.input.some((text) => text.includes("TEST_PROVIDER_ALWAYS_FAIL")) ||
        (once && !seenFailures.has(once))
      ) {
        if (once) seenFailures.add(once);
        response.writeHead(503, { "Content-Type": "application/json" }).end(
          JSON.stringify({
            error: { message: "private test content must never be logged" },
          }),
        );
        return;
      }
      const vectors = data.input.map((text, index) => {
        const digest = createHash("sha256").update(text).digest();
        return {
          index,
          embedding: Array.from({ length: 1536 }, (_, i) =>
            Math.sin((digest[i % digest.length] + 1) * (i + 1)),
          ),
        };
      });
      response.writeHead(200, { "Content-Type": "application/json" }).end(
        JSON.stringify({
          data: vectors,
          model: data.model,
          usage: { prompt_tokens: 1, total_tokens: 1 },
        }),
      );
    } catch {
      response.writeHead(400).end();
    }
  });
  await new Promise((resolve) => server.listen(port, host, resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}/v1`,
    requests: () => requests,
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}
