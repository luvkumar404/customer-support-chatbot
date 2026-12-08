import { createServer } from "node:http";

export function relevanceVector(text) {
  const vector = Array(1536).fill(0);
  vector[
    /refund|return/i.test(text) ? 0 : /ship|delivery/i.test(text) ? 1 : 2
  ] = 1;
  return vector;
}

export function chatFixtureHandler(requests = []) {
  return async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const input = JSON.parse(body);
    requests.push({ url: request.url, input });
    if (request.url === "/v1/embeddings") {
      response.writeHead(200, { "Content-Type": "application/json" }).end(
        JSON.stringify({
          data: input.input.map((text, index) => ({
            index,
            embedding: relevanceVector(text),
          })),
        }),
      );
      return;
    }
    const google = request.url.includes("streamGenerateContent");
    if (!google && request.url !== "/v1/chat/completions") {
      response.writeHead(404).end();
      return;
    }
    if (input.model === "fixture-primary-down") {
      response
        .writeHead(503, { "Content-Type": "application/json" })
        .end(JSON.stringify({ error: { message: "private fixture outage" } }));
      return;
    }
    response.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
    });
    if (google) {
      response.write(
        `data: ${JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: "Refunds are available " }] }, index: 0 }] })}\n\n`,
      );
      response.write(
        `data: ${JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: "within 30 days. [1]" }] }, finishReason: "STOP", index: 0 }], usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 10, totalTokenCount: 30 } })}\n\n`,
      );
    } else {
      for (const text of ["Refunds are available ", "within 30 days. [1]"]) {
        response.write(
          `data: ${JSON.stringify({ id: "fixture-completion", object: "chat.completion.chunk", created: 1, model: input.model, choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n`,
        );
      }
      response.write(
        `data: ${JSON.stringify({ id: "fixture-completion", object: "chat.completion.chunk", created: 1, model: input.model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 } })}\n\ndata: [DONE]\n\n`,
      );
    }
    response.end();
  };
}
export async function startChatFixture() {
  const requests = [];
  const handler = chatFixtureHandler(requests);
  const server = createServer((request, response) => {
    void handler(request, response).catch(() => response.writeHead(500).end());
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
