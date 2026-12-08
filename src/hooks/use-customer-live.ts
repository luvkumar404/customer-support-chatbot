"use client";
import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { socketCall } from "@/lib/live-client";
import type { LiveSnapshot } from "@/types/live";
export function useCustomerLive(
  token: string,
  conversationId: string,
  onSnapshot: (data: LiveSnapshot) => void,
) {
  const [connected, setConnected] = useState(false);
  const [typing, setTyping] = useState(false);
  const socket = useRef<Socket | null>(null);
  const callback = useRef(onSnapshot);
  const id = useRef(conversationId);
  const attempt = useRef<{
    conversationId: string;
    content: string;
    clientMessageId: string;
  } | null>(null);
  useEffect(() => {
    callback.current = onSnapshot;
    id.current = conversationId;
  }, [onSnapshot, conversationId]);
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    let current: Socket | undefined;
    let typingTimer: ReturnType<typeof setTimeout>;
    async function refresh() {
      if (!id.current) return;
      const wanted = id.current;
      try {
        if (current?.connected) {
          const data = await socketCall<LiveSnapshot>(
            current,
            "conversation:join",
            { conversationId: wanted },
          );
          if (id.current === wanted && !controller.signal.aborted)
            callback.current(data);
        } else {
          const response = await fetch("/api/widget/history", {
            method: "POST",
            credentials: "omit",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ conversationId: id.current }),
            signal: controller.signal,
          });
          if (response.ok) {
            const data = await response.json();
            if (id.current === wanted && !controller.signal.aborted)
              callback.current(data);
          }
        }
      } catch {}
    }
    async function connect() {
      try {
        const response = await fetch("/api/widget/realtime", {
          method: "POST",
          credentials: "omit",
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!response.ok) return;
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (current) {
          current.auth = { kind: "customer", token: result.token };
          current.disconnect().connect();
          return;
        }
        current = io(result.url, {
          auth: { kind: "customer", token: result.token },
          transports: ["websocket"],
          withCredentials: false,
          retries: 1,
          ackTimeout: 10000,
        });
        socket.current = current;
        current.on("connect", () => {
          setConnected(true);
          void refresh();
        });
        current.on("disconnect", () => setConnected(false));
        current.on("conversation:changed", (data) => {
          if (data.conversationId === id.current) void refresh();
        });
        current.on("typing", (data) => {
          if (data.conversationId !== id.current || data.kind !== "agent")
            return;
          clearTimeout(typingTimer);
          setTyping(data.active);
          typingTimer = setTimeout(() => setTyping(false), 3000);
        });
      } catch {}
    }
    void connect();
    const poll = setInterval(() => void refresh(), 5000);
    const renew = setInterval(() => void connect(), 240000);
    return () => {
      controller.abort();
      clearInterval(poll);
      clearInterval(renew);
      clearTimeout(typingTimer);
      current?.disconnect();
      socket.current = null;
    };
  }, [token]);
  useEffect(() => {
    if (!conversationId || !socket.current?.connected) return;
    const current = socket.current;
    void socketCall<LiveSnapshot>(current, "conversation:join", {
      conversationId,
    })
      .then((data) => callback.current(data))
      .catch(() => {});
    return () => {
      if (current.connected)
        void socketCall(current, "conversation:leave", {
          conversationId,
        }).catch(() => {});
    };
  }, [conversationId]);
  async function handoff() {
    const response = await fetch("/api/widget/handoff", {
      method: "POST",
      credentials: "omit",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(conversationId ? { conversationId } : {}),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result as LiveSnapshot;
  }
  async function send(content: string) {
    if (
      !attempt.current ||
      attempt.current.content !== content ||
      attempt.current.conversationId !== conversationId
    )
      attempt.current = {
        conversationId,
        content,
        clientMessageId: crypto.randomUUID(),
      };
    let result: LiveSnapshot;
    if (socket.current?.connected)
      result = await socketCall<LiveSnapshot>(
        socket.current,
        "message:send",
        attempt.current,
      );
    else {
      const response = await fetch("/api/widget/messages", {
        method: "POST",
        credentials: "omit",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(attempt.current),
      });
      result = await response.json();
      if (!response.ok)
        throw new Error((result as unknown as { error: string }).error);
    }
    attempt.current = null;
    return result;
  }
  function setTypingState(active: boolean) {
    if (socket.current?.connected && conversationId)
      void socketCall(socket.current, "typing:set", {
        conversationId,
        active,
      }).catch(() => {});
  }
  return { connected, typing, handoff, send, setTyping: setTypingState };
}
