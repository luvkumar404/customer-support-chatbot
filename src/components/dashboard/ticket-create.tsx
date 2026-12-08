"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import type { TicketChoices } from "@/types/tickets";
export function TicketCreate({
  choices,
  initialConversationId = "",
}: {
  choices: TicketChoices;
  initialConversationId?: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [conversationId, setConversationId] = useState(initialConversationId);
  const request = useRef<{ body: string; id: string } | null>(null);
  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = {
      subject: String(form.get("subject")),
      priority: String(form.get("priority")),
      assigneeId: form.get("assigneeId") || null,
      ...(conversationId ? { conversationId } : {}),
      note: String(form.get("note")),
    };
    const body = JSON.stringify(input);
    if (request.current?.body !== body)
      request.current = { body, id: crypto.randomUUID() };
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, requestId: request.current.id }),
      });
      const ticket = await response.json();
      if (!response.ok) throw new Error(ticket.error);
      router.push(`/dashboard/tickets/${ticket.id}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create ticket.");
      setPending(false);
    }
  }
  return (
    <form
      onSubmit={create}
      className="max-w-2xl space-y-5 rounded-xl border bg-card p-7"
    >
      <label className="form-label">
        Subject
        <input
          name="subject"
          className="field"
          minLength={3}
          maxLength={160}
          required
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="form-label">
          Priority
          <select
            aria-label="Ticket priority"
            name="priority"
            className="field"
            defaultValue="NORMAL"
          >
            {["LOW", "NORMAL", "HIGH", "URGENT"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="form-label">
          Assignee
          <select
            aria-label="Ticket assignee"
            name="assigneeId"
            className="field"
          >
            <option value="">Unassigned</option>
            {choices.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="form-label">
        Linked conversation
        <select
          aria-label="Linked conversation"
          className="field"
          value={conversationId}
          onChange={(e) => setConversationId(e.target.value)}
        >
          <option value="">No linked conversation</option>
          {initialConversationId &&
            !choices.conversations.some(
              (c) => c.id === initialConversationId,
            ) && (
              <option value={initialConversationId}>
                {initialConversationId}
              </option>
            )}
          {choices.conversations.map((c) => (
            <option key={c.id} value={c.id}>
              {c.id} · {c.status}
            </option>
          ))}
        </select>
      </label>
      <label className="form-label">
        Initial internal note
        <textarea
          name="note"
          className="field min-h-32 py-3"
          maxLength={5000}
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <Button disabled={pending}>
        {pending ? "Creating..." : "Create ticket"}
      </Button>
    </form>
  );
}
