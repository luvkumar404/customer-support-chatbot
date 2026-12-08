"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ChatEvent, ChatMessage, ProviderName } from "@/types/chat";

export function TestChat({
  initialOrder,
  initialChats,
}: {
  initialOrder: ProviderName[];
  initialChats: { id: string; createdAt: string }[];
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chats, setChats] = useState(initialChats);
  const [conversationId, setConversationId] = useState("");
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [order, setOrder] = useState(initialOrder.join(","));
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  async function load(id: string) {
    setError("");
    if (!id) {
      setConversationId("");
      setMessages([]);
      return;
    }
    setPending(true);
    try {
      const response = await fetch(
        `/api/chat?conversationId=${encodeURIComponent(id)}`,
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessages(result.messages);
      setConversationId(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load chat.");
    } finally {
      setPending(false);
    }
  }
  async function saveOrder() {
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/chat/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerOrder: order.split(",") }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setNotice("Provider order saved for this workspace.");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not save provider order.",
      );
    } finally {
      setPending(false);
    }
  }
  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (pending || !question.trim()) return;
    const text = question.trim();
    const customerId = crypto.randomUUID();
    const answerId = crypto.randomUUID();
    setPending(true);
    setError("");
    setNotice("");
    setQuestion("");
    setMessages((m) => [
      ...m,
      { id: customerId, role: "CUSTOMER", content: text, sources: [] },
      { id: answerId, role: "AI", content: "", sources: [] },
    ]);
    const controller = new AbortController();
    abort.current = controller;
    let completed = false;
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: text,
          ...(conversationId ? { conversationId } : {}),
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error((await response.json()).error);
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary: number;
        while ((boundary = buffer.indexOf("\n\n")) !== -1) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          if (!frame.startsWith("data: ")) continue;
          const part: ChatEvent = JSON.parse(frame.slice(6));
          if (part.type === "error") throw new Error(part.error);
          if (part.type === "meta") {
            setConversationId(part.conversationId);
            setChats((c) =>
              c.some((item) => item.id === part.conversationId)
                ? c
                : [
                    {
                      id: part.conversationId,
                      createdAt: new Date().toISOString(),
                    },
                    ...c,
                  ].slice(0, 20),
            );
          }
          if (part.type === "delta")
            setMessages((m) =>
              m.map((item) =>
                item.id === answerId
                  ? { ...item, content: item.content + part.text }
                  : item,
              ),
            );
          if (part.type === "done") {
            completed = true;
            setMessages((m) =>
              m.map((item) =>
                item.id === answerId
                  ? { ...item, sources: part.sources }
                  : item,
              ),
            );
            setNotice(
              part.handoffSuggested
                ? "Contact your support team for more help."
                : `Answered by ${part.provider}.`,
            );
          }
        }
      }
      if (!completed)
        throw new Error("The answer was interrupted. Please retry.");
    } catch (e) {
      setError(
        e instanceof Error && e.name !== "AbortError"
          ? e.message
          : "Answer stopped. You can ask again.",
      );
      // Incomplete exchanges are not stored on the server.
      setMessages((m) =>
        m.filter((item) => item.id !== customerId && item.id !== answerId),
      );
      setQuestion(text);
    } finally {
      setPending(false);
      abort.current = null;
    }
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-5">
        <label className="form-label flex-1">
          Provider order
          <select
            className="field"
            value={order}
            onChange={(e) => setOrder(e.target.value)}
            disabled={pending}
          >
            <option value="openai,gemini">OpenAI → Gemini</option>
            <option value="gemini,openai">Gemini → OpenAI</option>
            <option value="openai">OpenAI only</option>
            <option value="gemini">Gemini only</option>
          </select>
        </label>
        <Button onClick={saveOrder} disabled={pending} variant="outline">
          Save provider order
        </Button>
        <p className="w-full text-xs text-muted-foreground">
          Configure provider API keys on the server. Document search always uses
          OpenAI embeddings.
        </p>
      </div>
      <div className="flex items-end gap-3">
        <label className="form-label flex-1">
          Recent chats
          <select
            className="field"
            disabled={pending}
            value={conversationId}
            onChange={(e) => void load(e.target.value)}
          >
            <option value="">New conversation</option>
            {chats.map((c) => (
              <option key={c.id} value={c.id}>
                {new Date(c.createdAt).toLocaleString()}
              </option>
            ))}
          </select>
        </label>
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => void load("")}
        >
          New chat
        </Button>
      </div>
      <div
        role="log"
        aria-label="Chat messages"
        aria-live="polite"
        className="min-h-72 space-y-5 rounded-xl border bg-card p-6"
      >
        {!messages.length && (
          <p className="text-sm text-muted-foreground">
            Try “What is our refund policy?” after adding a knowledge source.
          </p>
        )}
        {messages.map((m) => (
          <article
            key={m.id}
            className={`rounded-lg p-4 ${m.role === "CUSTOMER" ? "ml-8 bg-muted" : "mr-8 border"}`}
          >
            <p className="mb-2 text-xs font-semibold text-muted-foreground">
              {m.role === "CUSTOMER" ? "You" : "Assistant"}
            </p>
            <p className="whitespace-pre-wrap text-sm leading-7">
              {m.content || "Finding an answer…"}
            </p>
            {m.sources?.length > 0 && (
              <div className="mt-4 space-y-2 border-t pt-3">
                {m.sources.map((s) => (
                  <details key={s.chunkId} className="text-xs">
                    <summary className="cursor-pointer font-medium">
                      [{s.number}] {s.title}
                    </summary>
                    <p className="mt-2 whitespace-pre-wrap leading-6 text-muted-foreground">
                      {s.content}
                    </p>
                  </details>
                ))}
              </div>
            )}
          </article>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      <form onSubmit={send} className="space-y-3">
        <label className="form-label">
          Your question
          <textarea
            className="field min-h-24"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={2000}
            required
            disabled={pending}
          />
        </label>
        <div className="flex gap-3">
          <Button type="submit" disabled={pending || !question.trim()}>
            {pending ? "Answering…" : "Send question"}
          </Button>
          {pending && (
            <Button
              type="button"
              variant="outline"
              onClick={() => abort.current?.abort()}
            >
              Stop answer
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
