import { api, assertSameOrigin } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { reprocessSource } from "@/server/services/knowledge.service";
export async function POST(
  request: Request,
  context: { params: Promise<{ sourceId: string }> },
) {
  return api(async () => {
    assertSameOrigin(request);
    return reprocessSource(
      await requireActor(),
      (await context.params).sourceId,
    );
  }, 202);
}
