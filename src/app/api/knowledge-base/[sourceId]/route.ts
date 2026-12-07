import { api, assertSameOrigin } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { deleteSource } from "@/server/services/knowledge.service";
export async function DELETE(
  request: Request,
  context: { params: Promise<{ sourceId: string }> },
) {
  return api(async () => {
    assertSameOrigin(request);
    return deleteSource(await requireActor(), (await context.params).sourceId);
  }, 202);
}
