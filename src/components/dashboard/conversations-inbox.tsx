"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { socketCall } from "@/lib/live-client";
import { ChatTranscript } from "@/components/chat/transcript";
import { Button } from "@/components/ui/button";
import type { ConversationSummary, LiveSnapshot } from "@/types/live";
type InboxData = {
  conversations: ConversationSummary[];
  membershipId: string;
  profile: { status: "ONLINE" | "OFFLINE"; maxConcurrent: number };
};
export function ConversationsInbox({
  initial,
  url,
  isAdmin,
  initialSelectedId = "",
}: {
  initial: InboxData;
  url: string;
  isAdmin: boolean;
  initialSelectedId?: string;
}) {
  const [data, setData] = useState(initial);
  const [selected, setSelected] = useState(initialSelectedId);
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState(initial.profile.status);
  const [capacity, setCapacity] = useState(initial.profile.maxConcurrent);
  const [filter, setFilter] = useState("ALL");
  const socket = useRef<Socket | null>(null);
  const currentId = useRef("");
  const attempt = useRef<{
    conversationId: string;
    clientMessageId: string;
    content: string;
  } | null>(null);
  useEffect(() => {
    currentId.current = selected;
  }, [selected]);
  useEffect(() => {
    const current = io(url, {
      auth: { kind: "agent" },
      transports: ["websocket"],
      withCredentials: true,
      retries: 1,
      ackTimeout: 10000,
    });
    socket.current = current;
    let refreshTimer: ReturnType<typeof setTimeout>;
    let typingTimer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function refresh() {
      try {
        const response = await fetch("/api/conversations");
        if (!response.ok) throw new Error("Could not refresh conversations.");
        const result = await response.json();
        if (stopped) return;
        setData(result);
        const id = currentId.current;
        if (id) {
          const response = await fetch(
            `/api/conversations/${encodeURIComponent(id)}`,
          );
          if (response.ok) {
            const value = await response.json();
            if (!stopped && currentId.current === id) setSnapshot(value);
          }
        }
      } catch {}
    }
    current.on("connect", () => {
      setConnected(true);
      setError("");
      void refresh();
      if (currentId.current)
        void socketCall<LiveSnapshot>(current, "conversation:join", {
          conversationId: currentId.current,
        })
          .then(setSnapshot)
          .catch(() => {});
    });
    current.on("disconnect", () => setConnected(false));
    current.on("connect_error", () => {
      setConnected(false);
      setError(
        "Live updates are unavailable. Reconnect to become available for assignments.",
      );
    });
    current.on("conversation:changed", () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => void refresh(), 80);
    });
    current.on("typing", (value) => {
      if (
        value.conversationId !== currentId.current ||
        value.kind !== "customer"
      )
        return;
      clearTimeout(typingTimer);
      setTyping(value.active);
      typingTimer = setTimeout(() => setTyping(false), 3000);
    });
    const poll = setInterval(() => void refresh(), 5000);
    return () => {
      stopped = true;
      clearInterval(poll);
      clearTimeout(refreshTimer);
      clearTimeout(typingTimer);
      current.disconnect();
      socket.current = null;
    };
  }, [url]);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    const current = socket.current;
    void fetch(`/api/conversations/${encodeURIComponent(selected)}`, {
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw new Error("Could not load conversation.");
        return r.json();
      })
      .then((value) => {
        if (!controller.signal.aborted) setSnapshot(value);
      })
      .catch(() => {});
    if (current?.connected)
      void socketCall<LiveSnapshot>(current, "conversation:join", {
        conversationId: selected,
      })
        .then((value) => {
          if (!controller.signal.aborted) setSnapshot(value);
        })
        .catch(() => {});
    return () => {
      controller.abort();
      if (current?.connected)
        void socketCall(current, "conversation:leave", {
          conversationId: selected,
        }).catch(() => {});
    };
  }, [selected]);
  async function availability(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setPending(true);
    try {
      if (!socket.current?.connected)
        throw new Error("Connect to live updates first.");
      await socketCall(socket.current, "availability:set", {
        status,
        maxConcurrent: capacity,
      });
      setNotice(
        status === "ONLINE"
          ? "Available for conversations."
          : "You are offline.",
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not update availability.",
      );
    } finally {
      setPending(false);
    }
  }
  async function send(event: React.FormEvent) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || !selected || pending) return;
    setPending(true);
    setError("");
    try {
      if (!socket.current?.connected)
        throw new Error("Reconnect before sending a reply.");
      if (
        !attempt.current ||
        attempt.current.content !== content ||
        attempt.current.conversationId !== selected
      )
        attempt.current = {
          conversationId: selected,
          clientMessageId: crypto.randomUUID(),
          content,
        };
      setSnapshot(
        await socketCall<LiveSnapshot>(
          socket.current,
          "message:send",
          attempt.current,
        ),
      );
      attempt.current = null;
      setDraft("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send your reply.");
    } finally {
      setPending(false);
    }
  }
  async function transition(action: "return_ai" | "close") {
    setPending(true);
    setError("");
    try {
      const response = await fetch(
        `/api/conversations/${encodeURIComponent(selected)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        },
      );
      const value = await response.json();
      if (!response.ok) throw new Error(value.error);
      setSnapshot(value);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not update conversation.",
      );
    } finally {
      setPending(false);
    }
  }
  const assigned =
    snapshot?.conversation.status === "HUMAN" &&
    snapshot.conversation.assignedAgentId === initial.membershipId;
  return (
    <div className="space-y-5">
      <form
        onSubmit={availability}
        className="flex flex-wrap items-end gap-4 rounded-xl border bg-card p-5"
      >
        <label className="form-label">
          Availability
          <select
            aria-label="Availability"
            className="field"
            value={status}
            onChange={(e) => setStatus(e.target.value as "ONLINE" | "OFFLINE")}
          >
            <option value="OFFLINE">Offline</option>
            <option value="ONLINE">Online</option>
          </select>
        </label>
        <label className="form-label">
          Maximum conversations
          <input
            type="number"
            className="field w-28"
            min={1}
            max={20}
            value={capacity}
            onChange={(e) => setCapacity(Number(e.target.value))}
          />
        </label>
        <Button disabled={pending || !connected}>Save availability</Button>
        <span className="pb-3 text-xs text-muted-foreground">
          {connected ? "Live updates connected" : "Live updates disconnected"}
        </span>
        {!connected && (
          <Button
            type="button"
            variant="outline"
            onClick={() => socket.current?.connect()}
          >
            Reconnect
          </Button>
        )}
      </form>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-primary">
          {notice}
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
        <aside className="space-y-3 rounded-xl border bg-card p-4">
          <label className="form-label">
            Filter conversations
            <select
              className="field"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              {["ALL", "WAITING_HUMAN", "HUMAN", "AI", "CLOSED"].map((s) => (
                <option key={s} value={s}>
                  {s.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </label>
          {!data.conversations.length && (
            <p className="py-6 text-sm text-muted-foreground">
              Customer conversations will appear here.
            </p>
          )}
          {data.conversations
            .filter((c) => filter === "ALL" || c.status === filter)
            .map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={selected === c.id}
                className={`w-full rounded-lg border p-3 text-left text-sm ${selected === c.id ? "border-primary bg-primary/5" : "bg-white"}`}
                onClick={() => {
                  setSelected(c.id);
                  setDraft("");
                  setError("");
                }}
              >
                <span className="block font-semibold">
                  Conversation {c.id.slice(-6)}
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {c.status.replaceAll("_", " ")}
                  {c.assignedAgentId === initial.membershipId
                    ? " · Assigned to you"
                    : ""}
                </span>
                {c.ticketId && (
                  <span className="mt-1 block text-xs text-muted-foreground">
                    Follow-up ticket created
                  </span>
                )}
              </button>
            ))}
        </aside>
        <section className="min-w-0 space-y-4">
          {snapshot && snapshot.conversation.id === selected ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-semibold">
                  Conversation {selected.slice(-6)}
                </h2>
                <div className="flex gap-2">
                  <Button asChild variant="outline">
                    <Link
                      href={
                        snapshot.conversation.ticketId
                          ? `/dashboard/tickets/${snapshot.conversation.ticketId}`
                          : `/dashboard/tickets/new?conversationId=${selected}`
                      }
                    >
                      {snapshot.conversation.ticketId
                        ? "Open ticket"
                        : "Create ticket"}
                    </Link>
                  </Button>
                  <Button
                    variant="outline"
                    disabled={!assigned || pending}
                    onClick={() => void transition("return_ai")}
                  >
                    Return to AI
                  </Button>
                  <Button
                    variant="outline"
                    disabled={
                      pending ||
                      !(
                        assigned ||
                        (isAdmin &&
                          snapshot.conversation.status === "WAITING_HUMAN")
                      )
                    }
                    onClick={() => void transition("close")}
                  >
                    Close conversation
                  </Button>
                </div>
              </div>
              <ChatTranscript
                messages={snapshot.messages}
                empty="No messages yet."
              />
              {typing && (
                <p className="text-xs text-muted-foreground">
                  Customer is typing...
                </p>
              )}
              <form onSubmit={send} className="space-y-3">
                <label className="form-label">
                  Your reply
                  <textarea
                    className="field min-h-24 py-3"
                    disabled={!assigned || pending || !connected}
                    maxLength={2000}
                    value={draft}
                    onChange={(e) => {
                      setDraft(e.target.value);
                      if (socket.current?.connected)
                        void socketCall(socket.current, "typing:set", {
                          conversationId: selected,
                          active: !!e.target.value,
                        }).catch(() => {});
                    }}
                  />
                </label>
                <Button
                  disabled={!assigned || pending || !connected || !draft.trim()}
                >
                  Send reply
                </Button>
              </form>
            </>
          ) : (
            <div className="flex min-h-80 items-center justify-center rounded-xl border bg-card p-8 text-sm text-muted-foreground">
              Select a conversation to read its history.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
