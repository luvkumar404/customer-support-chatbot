"use client";
import { useEffect, useRef, useState } from "react";
import {
  ChatTranscript,
  type DisplayMessage,
} from "@/components/chat/transcript";
import { readChatStream } from "@/lib/read-chat-stream";
import type { WidgetSettings } from "@/schemas/widget";
import { useCustomerLive } from "@/hooks/use-customer-live";
import type { LiveSnapshot, LiveStatus } from "@/types/live";
import { ContactForm } from "@/components/widget/contact-form";
import { CsatForm } from "@/components/widget/csat-form";
type Appearance = Pick<
  WidgetSettings,
  "title" | "welcomeMessage" | "brandColor" | "position"
>;
export function WidgetChat({
  widgetKey,
  parentOrigin,
  appearance,
}: {
  widgetKey: string;
  parentOrigin: string;
  appearance: Appearance;
}) {
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [token, setToken] = useState("");
  const [conversationId, setConversationId] = useState("");
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [status, setStatus] = useState<LiveStatus>("AI");
  const [showContact, setShowContact] = useState(false);
  const live = useCustomerLive(token, conversationId, (snapshot) => {
    setStatus(snapshot.conversation.status);
    if (!pending) setMessages(snapshot.messages);
  });
  const input = useRef<HTMLTextAreaElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  function post(data: Record<string, unknown>) {
    window.parent.postMessage({ ...data, key: widgetKey }, parentOrigin);
  }
  useEffect(() => {
    const controller = new AbortController();
    let initialized = false;
    const postToParent = (data: Record<string, unknown>) =>
      window.parent.postMessage({ ...data, key: widgetKey }, parentOrigin);
    async function initialize(saved: {
      token?: string;
      conversationId?: string;
    }) {
      try {
        async function session(oldToken?: string) {
          return fetch("/api/widget/session", {
            method: "POST",
            credentials: "omit",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              key: widgetKey,
              parentOrigin,
              ...(oldToken ? { token: oldToken } : {}),
            }),
            signal: controller.signal,
          });
        }
        let response = await session(saved.token);
        let id = saved.conversationId;
        if (response.status === 401 && saved.token) {
          postToParent({ type: "relay:reset" });
          id = undefined;
          response = await session();
        }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        setToken(result.token);
        postToParent({ type: "relay:session", token: result.token });
        if (id) {
          const history = await fetch("/api/widget/history", {
            method: "POST",
            credentials: "omit",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${result.token}`,
            },
            body: JSON.stringify({ conversationId: id }),
            signal: controller.signal,
          });
          const data = await history.json();
          if (history.ok) {
            setMessages(data.messages);
            setStatus(data.conversation.status);
            setConversationId(id);
          } else if (history.status === 404)
            postToParent({ type: "relay:conversation", conversationId: "" });
          else throw new Error(data.error);
        }
      } catch (e) {
        if (!controller.signal.aborted)
          setError(
            e instanceof Error ? e.message : "Could not connect to support.",
          );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    const listener = (event: MessageEvent) => {
      if (
        event.source !== window.parent ||
        event.origin !== parentOrigin ||
        event.data?.key !== widgetKey
      )
        return;
      if (event.data.type === "relay:focus") input.current?.focus();
      if (event.data.type !== "relay:init" || initialized) return;
      initialized = true;
      const token =
        typeof event.data.token === "string" && event.data.token.length <= 3000
          ? event.data.token
          : undefined;
      const conversationId =
        typeof event.data.conversationId === "string" &&
        event.data.conversationId.length <= 100
          ? event.data.conversationId
          : undefined;
      void initialize({ token, conversationId });
    };
    window.addEventListener("message", listener);
    postToParent({ type: "relay:appearance", ...appearance });
    postToParent({ type: "relay:resize", height: 600 });
    postToParent({ type: "relay:ready" });
    const timer = setTimeout(() => {
      if (!initialized) {
        setLoading(false);
        setError("Open this chat from the support button on the website.");
      }
    }, 10000);
    return () => {
      clearTimeout(timer);
      controller.abort();
      abort.current?.abort();
      window.removeEventListener("message", listener);
    };
  }, [widgetKey, parentOrigin, appearance]);
  useEffect(() => {
    scroll.current?.scrollTo({
      top: scroll.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages]);
  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (!token || loading || pending || !question.trim()) return;
    const text = question.trim();
    if (status !== "AI") {
      setPending(true);
      setError("");
      try {
        const snapshot = await live.send(text);
        setMessages(snapshot.messages);
        setStatus(snapshot.conversation.status);
        setQuestion("");
      } catch (e) {
        setError(
          e instanceof Error ? e.message : "Could not send your message.",
        );
      } finally {
        setPending(false);
      }
      return;
    }
    const customerId = crypto.randomUUID();
    const answerId = crypto.randomUUID();
    setQuestion("");
    setPending(true);
    setError("");
    setNotice("");
    setMessages((m) => [
      ...m,
      { id: customerId, role: "CUSTOMER", content: text, sources: [] },
      { id: answerId, role: "AI", content: "", sources: [] },
    ]);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const response = await fetch("/api/widget/chat", {
        method: "POST",
        credentials: "omit",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          question: text,
          ...(conversationId ? { conversationId } : {}),
        }),
        signal: controller.signal,
      });
      await readChatStream(response, (part) => {
        if (part.type === "meta") {
          setConversationId(part.conversationId);
          post({
            type: "relay:conversation",
            conversationId: part.conversationId,
          });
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
          setMessages((m) =>
            m.map((item) =>
              item.id === answerId ? { ...item, sources: part.sources } : item,
            ),
          );
          if (part.handoffSuggested)
            setNotice("Please contact the support team for more help.");
        }
      });
    } catch (e) {
      setError(
        e instanceof Error && e.name !== "AbortError"
          ? e.message
          : "Answer stopped. You can ask again.",
      );
      setMessages((m) =>
        m.filter((item) => item.id !== customerId && item.id !== answerId),
      );
      setQuestion(text);
    } finally {
      setPending(false);
      abort.current = null;
      input.current?.focus();
    }
  }
  async function requestHuman() {
    setPending(true);
    setError("");
    try {
      const snapshot: LiveSnapshot = await live.handoff();
      setConversationId(snapshot.conversation.id);
      setStatus(snapshot.conversation.status);
      setMessages(snapshot.messages);
      setNotice("");
      post({
        type: "relay:conversation",
        conversationId: snapshot.conversation.id,
      });
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not request a human agent.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <main
      className="flex h-dvh flex-col overflow-hidden bg-white"
      onKeyDown={(e) => {
        if (e.key === "Escape") post({ type: "relay:close" });
      }}
    >
      <header
        className="flex items-center justify-between gap-3 p-5 text-white"
        style={{ backgroundColor: appearance.brandColor }}
      >
        <div>
          <h1 className="break-words text-lg font-semibold">
            {appearance.title}
          </h1>
          <p className="mt-1 text-xs">
            {status === "AI"
              ? "Your AI support assistant"
              : status === "HUMAN"
                ? "Connected to a support agent"
                : status === "WAITING_HUMAN"
                  ? "Waiting for an available agent"
                  : "Conversation closed"}
          </p>
        </div>
        <button
          type="button"
          aria-label="Close support chat"
          className="rounded-lg border border-white/40 px-3 py-2 text-sm"
          onClick={() => post({ type: "relay:close" })}
        >
          Close
        </button>
      </header>
      <div ref={scroll} className="min-h-0 flex-1 overflow-y-auto">
        <ChatTranscript
          compact
          messages={messages}
          empty={appearance.welcomeMessage}
        />
      </div>
      <footer className="space-y-3 border-t p-4">
        {status === "CLOSED" && token && conversationId && (
          <CsatForm
            key={conversationId}
            token={token}
            conversationId={conversationId}
          />
        )}
        {status === "AI" && conversationId && !pending && (
          <button
            type="button"
            className="text-xs underline"
            onClick={async () => {
              try {
                const r = await fetch("/api/widget/close", {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`,
                  },
                  body: JSON.stringify({ conversationId }),
                });
                const d = await r.json();
                if (!r.ok) throw new Error(d.error);
                setStatus("CLOSED");
              } catch (e) {
                setError(
                  e instanceof Error
                    ? e.message
                    : "Could not close conversation.",
                );
              }
            }}
          >
            End conversation
          </button>
        )}
        {live.typing && (
          <p className="text-xs text-muted-foreground">
            Support agent is typing...
          </p>
        )}
        {status === "WAITING_HUMAN" && (
          <p role="status" className="text-xs text-muted-foreground">
            Your request is queued. You can leave a message while you wait.
          </p>
        )}
        {status === "HUMAN" && !live.connected && (
          <p className="text-xs text-muted-foreground">
            Reconnecting to live updates...
          </p>
        )}
        {status === "AI" && (
          <button
            type="button"
            className="text-xs font-medium underline"
            disabled={!token || loading || pending}
            onClick={() => void requestHuman()}
          >
            Talk to a human
          </button>
        )}
        {loading && (
          <p role="status" className="text-sm text-muted-foreground">
            Connecting to support...
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-xs text-muted-foreground">
            {notice}
          </p>
        )}
        {!loading && !token && (
          <button
            className="text-sm underline"
            onClick={() => window.location.reload()}
          >
            Reconnect
          </button>
        )}
        {(!showContact || status === "CLOSED") && (
          <form onSubmit={send} className="space-y-3">
            <label className="form-label text-xs">
              Your question
              <textarea
                ref={input}
                className="field min-h-20 resize-none py-2"
                maxLength={2000}
                required
                disabled={!token || loading || pending || status === "CLOSED"}
                value={question}
                onChange={(e) => {
                  setQuestion(e.target.value);
                  live.setTyping(e.target.value.length > 0);
                }}
              />
            </label>
            <div className="flex items-center justify-between gap-3">
              <button
                type="submit"
                disabled={
                  !token ||
                  loading ||
                  pending ||
                  status === "CLOSED" ||
                  !question.trim()
                }
                className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {pending ? "Answering..." : "Send question"}
              </button>
              {pending ? (
                <button
                  type="button"
                  className="text-xs underline"
                  onClick={() => abort.current?.abort()}
                >
                  Stop answer
                </button>
              ) : (
                <button
                  type="button"
                  disabled={loading}
                  className="text-xs text-muted-foreground underline"
                  onClick={() => {
                    setMessages([]);
                    setConversationId("");
                    setStatus("AI");
                    setShowContact(false);
                    setError("");
                    setNotice("");
                    post({ type: "relay:conversation", conversationId: "" });
                  }}
                >
                  New chat
                </button>
              )}
            </div>
          </form>
        )}
        {token && !loading && status !== "CLOSED" && (
          <button
            type="button"
            className="text-xs font-medium underline"
            disabled={pending}
            onClick={() => setShowContact((value) => !value)}
          >
            {showContact ? "Hide contact form" : "Leave contact details"}
          </button>
        )}
        {showContact && status !== "CLOSED" && (
          <div className="max-h-80 overflow-y-auto">
            <ContactForm
              token={token}
              conversationId={conversationId}
              disabled={pending || loading}
              onSaved={(id) => {
                setConversationId(id);
                post({ type: "relay:conversation", conversationId: id });
              }}
            />
          </div>
        )}
        <p className="text-[10px] text-muted-foreground">
          AI answers may make mistakes. Check with the support team when needed.
        </p>
      </footer>
    </main>
  );
}
