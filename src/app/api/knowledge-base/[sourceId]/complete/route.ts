import { api, assertSameOrigin } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { completeUpload } from "@/server/services/knowledge.service";
export async function POST(
  request: Request,
  context: { params: Promise<{ sourceId: string }> },
) {
  return api(async () => {
    assertSameOrigin(request);
    return completeUpload(
      await requireActor(),
      (await context.params).sourceId,
    );
  }, 202);
}
