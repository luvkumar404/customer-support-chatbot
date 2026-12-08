import { api, assertSameOrigin, readJson } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { chatResponse } from "@/lib/chat-stream";
import { chatSchema } from "@/schemas/chat";
import {
  getChat,
  listChats,
  prepareChat,
} from "@/server/services/chat.service";

export const runtime = "nodejs";
export const maxDuration = 150;
export async function POST(request: Request) {
  return api(async () => {
    assertSameOrigin(request);
    const actor = await requireActor();
    const input = await readJson(request, chatSchema);
    const abort = new AbortController();
    const signal = AbortSignal.any([
      request.signal,
      abort.signal,
      AbortSignal.timeout(140000),
    ]);
    return chatResponse(await prepareChat(actor, input, signal), abort);
  });
}
export async function GET(request: Request) {
  return api(async () => {
    const actor = await requireActor();
    const id = new URL(request.url).searchParams.get("conversationId");
    return id ? getChat(actor, id) : { conversations: await listChats(actor) };
  });
}
