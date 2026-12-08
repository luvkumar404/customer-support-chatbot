export type DisplayMessage = {
  id: string;
  role: string;
  content: string;
  sources: { number: number; title: string; content?: string }[];
};
export function ChatTranscript({
  messages,
  empty,
  compact = false,
}: {
  messages: DisplayMessage[];
  empty: string;
  compact?: boolean;
}) {
  return (
    <div
      role="log"
      aria-label="Chat messages"
      aria-live="polite"
      className={
        compact
          ? "space-y-4 p-4"
          : "min-h-72 space-y-5 rounded-xl border bg-card p-6"
      }
    >
      {!messages.length && (
        <p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
          {empty}
        </p>
      )}
      {messages.map((m) => (
        <article
          key={m.id}
          className={`rounded-xl p-4 ${m.role === "CUSTOMER" ? "ml-6 bg-muted" : "mr-4 border bg-white"}`}
        >
          <p className="mb-2 text-xs font-semibold text-muted-foreground">
            {m.role === "CUSTOMER"
              ? "Customer"
              : m.role === "AGENT"
                ? "Support agent"
                : m.role === "SYSTEM"
                  ? "Conversation update"
                  : "Assistant"}
          </p>
          <p className="whitespace-pre-wrap break-words text-sm leading-6">
            {m.content || "Finding an answer..."}
          </p>
          {m.sources?.length > 0 && (
            <div className="mt-3 space-y-2 border-t pt-3">
              {m.sources.map((s) =>
                s.content ? (
                  <details key={s.number} className="text-xs">
                    <summary className="cursor-pointer font-medium">
                      [{s.number}] {s.title}
                    </summary>
                    <p className="mt-2 whitespace-pre-wrap leading-6 text-muted-foreground">
                      {s.content}
                    </p>
                  </details>
                ) : (
                  <p key={s.number} className="text-xs text-muted-foreground">
                    [{s.number}] {s.title}
                  </p>
                ),
              )}
            </div>
          )}
        </article>
      ))}
    </div>
  );
}
