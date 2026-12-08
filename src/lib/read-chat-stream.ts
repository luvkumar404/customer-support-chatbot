import type { ChatEvent } from "@/types/chat";
export async function readChatStream(
  response: Response,
  onEvent: (event: ChatEvent) => void,
) {
  if (!response.ok) {
    const result = await response.json();
    const retry = response.headers.get("retry-after");
    throw new Error(
      `${result.error ?? "Could not send your question."}${retry ? ` Try again in ${retry} seconds.` : ""}`,
    );
  }
  if (!response.body) throw new Error("No answer stream was received.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let completed = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary: number;
      while ((boundary = buffer.indexOf("\n\n")) >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        if (!frame.startsWith("data: ")) continue;
        const part: ChatEvent = JSON.parse(frame.slice(6));
        if (part.type === "error") throw new Error(part.error);
        onEvent(part);
        if (part.type === "done") completed = true;
      }
      if (buffer.length > 200000)
        throw new Error("The answer stream is invalid.");
    }
    if (!completed)
      throw new Error("The answer was interrupted. Please retry.");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
