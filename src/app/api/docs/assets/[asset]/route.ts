import { readFile } from "node:fs/promises";
import { join } from "node:path";
import getSwaggerPath from "swagger-ui-dist/absolute-path.js";
const directory = getSwaggerPath();
export async function GET(
  _request: Request,
  context: { params: Promise<{ asset: string }> },
) {
  const { asset } = await context.params;
  const files: Record<string, { path: string; type: string }> = {
    "swagger-ui.css": {
      path: join(directory, "swagger-ui.css"),
      type: "text/css",
    },
    "swagger-ui-bundle.js": {
      path: join(directory, "swagger-ui-bundle.js"),
      type: "application/javascript",
    },
  };
  const file = Object.hasOwn(files, asset) ? files[asset] : null;
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(await readFile(file.path, "utf8"), {
    headers: {
      "Content-Type": file.type,
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
