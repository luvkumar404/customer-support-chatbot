import { createServer } from "node:http";
import { createServer as createTlsServer } from "node:https";
export async function startWidgetHost(
  port = 3200,
  appOrigin = "http://127.0.0.1:3100",
  tls,
) {
  const snippet = new URL("/widget.js", appOrigin).href;
  const respond = (request, response) => {
    const key = new URL(request.url, "http://localhost").searchParams.get(
      "key",
    );
    if (!key || !/^[a-f0-9-]{36}$/i.test(key)) {
      response.writeHead(400).end();
      return;
    }
    response
      .writeHead(200, {
        "Content-Type": "text/html",
        "Cache-Control": "no-store",
      })
      .end(
        `<!doctype html><html lang="en"><head><title>Widget test website</title><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><h1>A separate website</h1><p>This plain HTML page embeds Relay using only its public snippet.</p><script src="${snippet}" data-key="${key}" async></script></body></html>`,
      );
  };
  const server = tls ? createTlsServer(tls, respond) : createServer(respond);
  await new Promise((resolve) => server.listen(port, resolve));
  return {
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
