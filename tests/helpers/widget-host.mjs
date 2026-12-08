import { createServer } from "node:http";
export async function startWidgetHost(port = 3200) {
  const server = createServer((request, response) => {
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
        `<!doctype html><html lang="en"><head><title>Widget test website</title><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><h1>A separate website</h1><p>This plain HTML page embeds Relay using only its public snippet.</p><script src="http://127.0.0.1:3100/widget.js" data-key="${key}" async></script></body></html>`,
      );
  });
  await new Promise((resolve) => server.listen(port, resolve));
  return {
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}
