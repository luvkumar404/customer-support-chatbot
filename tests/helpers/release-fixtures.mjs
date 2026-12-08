import { startWidgetHost } from "./widget-host.mjs";
import { startEmbeddingFixture } from "./embedding-fixture.mjs";
import { chatFixtureHandler } from "./chat-fixture.mjs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const tlsDirectory = process.env.FIXTURE_TLS_DIR;
const tls = {
  key: await readFile(join(tlsDirectory, "key.pem")),
  cert: await readFile(join(tlsDirectory, "cert.pem")),
};
const chat = chatFixtureHandler();
await startEmbeddingFixture(
  (request, response) =>
    request.url === "/health"
      ? response.writeHead(200).end()
      : chat(request, response),
  { host: "0.0.0.0", port: 3201 },
);
await startWidgetHost(3200, process.env.E2E_APP_ORIGIN, tls);
