import type { ChatEvent } from "@/types/chat";

export function chatResponse(
  events: AsyncGenerator<ChatEvent>,
  abort: AbortController,
) {
  const encoder = new TextEncoder();
  let cancelled = false;
  return new Response(
    new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const next = await events.next();
          if (cancelled) return;
          if (next.done) controller.close();
          else
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(next.value)}\n\n`),
            );
        } catch {
          if (!cancelled) {
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ type: "error", error: "The answer could not be completed. Please retry." })}\n\n`,
              ),
            );
            controller.close();
          }
        }
      },
      async cancel() {
        cancelled = true;
        abort.abort();
        await events.return(undefined);
      },
    }),
    {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no",
      },
    },
  );
}
