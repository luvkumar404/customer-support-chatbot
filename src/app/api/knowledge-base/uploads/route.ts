import { api, assertSameOrigin, readJson } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { uploadSchema } from "@/schemas/knowledge";
import { createUpload } from "@/server/services/knowledge.service";
export async function POST(request: Request) {
  return api(async () => {
    assertSameOrigin(request);
    const actor = await requireActor();
    return createUpload(actor, await readJson(request, uploadSchema));
  }, 201);
}
