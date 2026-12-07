import { api, assertSameOrigin, readJson } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { textSourceSchema } from "@/schemas/knowledge";
import {
  listKnowledgeSources,
  createTextSource,
} from "@/server/services/knowledge.service";
export async function GET() {
  return api(async () => listKnowledgeSources(await requireActor()));
}
export async function POST(request: Request) {
  return api(async () => {
    assertSameOrigin(request);
    const actor = await requireActor();
    return createTextSource(
      actor,
      await readJson(request, textSourceSchema, 512 * 1024),
    );
  }, 201);
}
