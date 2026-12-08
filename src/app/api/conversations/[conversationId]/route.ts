import { api, assertSameOrigin, readJson } from "@/lib/api";
import { requireActor } from "@/lib/session";
import {
  agentPrincipal,
  getLiveSnapshot,
  transitionConversation,
} from "@/server/services/live.service";
import { z } from "zod";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ conversationId: string }> },
) {
  return api(async () =>
    getLiveSnapshot(
      agentPrincipal(await requireActor()),
      (await params).conversationId,
    ),
  );
}
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ conversationId: string }> },
) {
  return api(async () => {
    assertSameOrigin(request);
    return transitionConversation(agentPrincipal(await requireActor()), {
      ...(await readJson(
        request,
        z.object({ action: z.enum(["return_ai", "close"]) }).strict(),
      )),
      conversationId: (await params).conversationId,
    });
  });
}
