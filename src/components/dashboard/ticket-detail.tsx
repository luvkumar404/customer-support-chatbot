"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ChatTranscript } from "@/components/chat/transcript";
import type {
  ActivityPage,
  TicketChoices,
  TicketDetail,
  TicketStatus,
  TicketPriority,
} from "@/types/tickets";
const labels: Record<string, string> = {
  CREATED: "Ticket created",
  IMPORTED: "Ticket imported",
  SUBJECT_CHANGED: "Subject changed",
  STATUS_CHANGED: "Status changed",
  PRIORITY_CHANGED: "Priority changed",
  ASSIGNEE_CHANGED: "Assignee changed",
  NOTE_ADDED: "Internal note",
  CONTACT_RECEIVED: "Customer requested a follow-up",
};
function changes(type: string, payload: unknown) {
  if (
    !payload ||
    typeof payload !== "object" ||
    !("from" in payload) ||
    !("to" in payload)
  )
    return "";
  const p = payload as Record<string, unknown>;
  const from = type === "ASSIGNEE_CHANGED" ? (p.fromName ?? p.from) : p.from;
  const to = type === "ASSIGNEE_CHANGED" ? (p.toName ?? p.to) : p.to;
  return `${from == null ? "Unassigned" : String(from)} → ${to == null ? "Unassigned" : String(to)}`;
}
export function TicketDetailView({
  initial,
  choices,
}: {
  initial: TicketDetail;
  choices: TicketChoices;
}) {
  const [ticket, setTicket] = useState(initial);
  const [subject, setSubject] = useState(initial.subject);
  const [status, setStatus] = useState(initial.status);
  const [priority, setPriority] = useState(initial.priority);
  const [assigneeId, setAssigneeId] = useState(initial.assigneeId ?? "");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [conflict, setConflict] = useState(false);
  const noteRequest = useRef<{ body: string; id: string } | null>(null);
  function apply(value: TicketDetail) {
    setTicket(value);
    setSubject(value.subject);
    setStatus(value.status);
    setPriority(value.priority);
    setAssigneeId(value.assigneeId ?? "");
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/tickets/${ticket.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          version: ticket.version,
          subject,
          status,
          priority,
          assigneeId: assigneeId || null,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setConflict(response.status === 409);
        throw new Error(result.error);
      }
      apply(result);
      setConflict(false);
      setNotice("Ticket updated.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update ticket.");
    } finally {
      setPending(false);
    }
  }
  async function reload() {
    setPending(true);
    try {
      const response = await fetch(`/api/tickets/${ticket.id}`);
      if (!response.ok) throw new Error("Could not reload ticket.");
      apply(await response.json());
      setConflict(false);
      setError("");
      setNotice("Ticket reloaded. Review the latest values before saving.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reload ticket.");
    } finally {
      setPending(false);
    }
  }
  async function addNote(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    setNotice("");
    if (noteRequest.current?.body !== note)
      noteRequest.current = { body: note, id: crypto.randomUUID() };
    try {
      const response = await fetch(`/api/tickets/${ticket.id}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: note, requestId: noteRequest.current.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setTicket((previous) => ({
        ...previous,
        activity: result.activity,
        thread: result.thread,
        contact: result.contact,
        ...(previous.subject === result.subject &&
        previous.status === result.status &&
        previous.priority === result.priority &&
        previous.assigneeId === result.assigneeId &&
        previous.managedByHandoff === result.managedByHandoff
          ? { version: result.version, updatedAt: result.updatedAt }
          : {}),
      }));
      setNote("");
      noteRequest.current = null;
      setNotice("Internal note added.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add note.");
    } finally {
      setPending(false);
    }
  }
  async function older() {
    setPending(true);
    try {
      const response = await fetch(
        `/api/tickets/${ticket.id}/events?before=${encodeURIComponent(ticket.activity.before!)}`,
      );
      const page: ActivityPage & { error?: string } = await response.json();
      if (!response.ok) throw new Error(page.error);
      setTicket((t) => ({
        ...t,
        activity: {
          items: [...page.items, ...t.activity.items],
          before: page.before,
        },
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load activity.");
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/dashboard/tickets"
          className="text-sm text-primary underline"
        >
          All tickets
        </Link>
        <span className="text-xs text-muted-foreground">
          {ticket.id} · {ticket.origin.toLowerCase()}
        </span>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <div className="space-y-6">
          <form
            onSubmit={save}
            className="space-y-5 rounded-xl border bg-card p-6"
          >
            <label className="form-label">
              Subject
              <input
                className="field"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                minLength={3}
                maxLength={160}
                required
              />
            </label>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="form-label">
                Status
                <select
                  aria-label="Ticket status"
                  className="field"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TicketStatus)}
                >
                  {["OPEN", "PENDING", "RESOLVED", "CLOSED"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label className="form-label">
                Priority
                <select
                  aria-label="Ticket priority"
                  className="field"
                  value={priority}
                  onChange={(e) =>
                    setPriority(e.target.value as TicketPriority)
                  }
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
                  className="field"
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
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
            <p className="text-xs leading-6 text-muted-foreground">
              {ticket.managedByHandoff
                ? "Status and assignee follow the live handoff. Editing either gives your team control of this ticket."
                : "Your team controls this ticket independently of the live conversation."}
            </p>
            <Button disabled={pending}>Save ticket</Button>
          </form>
          <section className="space-y-4 rounded-xl border bg-card p-6">
            <h2 className="font-semibold">Internal notes and activity</h2>
            <form onSubmit={addNote} className="space-y-3">
              <label className="form-label">
                Internal note
                <textarea
                  className="field min-h-28 py-3"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={5000}
                  required
                />
              </label>
              <p className="text-xs text-muted-foreground">
                Notes are visible to your workspace only and are kept in the
                audit trail.
              </p>
              <Button variant="outline" disabled={pending || !note.trim()}>
                Add internal note
              </Button>
            </form>
            {ticket.activity.before && (
              <Button
                variant="outline"
                disabled={pending}
                onClick={() => void older()}
              >
                Load older activity
              </Button>
            )}
            <ol
              aria-label="Ticket activity"
              className="space-y-4 border-t pt-4"
            >
              {ticket.activity.items.map((e) => (
                <li key={e.id} className="rounded-lg bg-muted/60 p-4 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-medium">
                      {labels[e.type] ?? e.type}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {e.createdAt.replace("T", " ").slice(0, 19)} UTC
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {e.actorName}
                  </p>
                  {changes(e.type, e.payload) && (
                    <p className="mt-2 break-words text-xs">
                      {changes(e.type, e.payload)}
                    </p>
                  )}
                  {e.body && (
                    <p className="mt-3 whitespace-pre-wrap break-words leading-6">
                      {e.body}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </section>
          {ticket.thread && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-semibold">Linked conversation</h2>
                <Link
                  className="text-xs text-primary underline"
                  href={`/dashboard/conversations?conversationId=${ticket.conversationId}`}
                >
                  Open in inbox
                </Link>
              </div>
              <ChatTranscript
                messages={ticket.thread.messages}
                empty="No messages yet."
              />
            </section>
          )}
        </div>
        <aside className="h-fit space-y-4 rounded-xl border bg-card p-5">
          <h2 className="font-semibold">Contact and context</h2>
          <p className="text-sm">
            {ticket.contact?.name ?? "No customer name provided"}
          </p>
          {ticket.contact?.email ? (
            <a
              className="block break-all text-sm text-primary underline"
              href={`mailto:${ticket.contact.email}`}
            >
              {ticket.contact.email}
            </a>
          ) : (
            <p className="text-xs text-muted-foreground">
              No contact email provided.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Created {ticket.createdAt.replace("T", " ").slice(0, 16)} UTC
          </p>
          {ticket.conversationId && (
            <p className="break-all text-xs text-muted-foreground">
              Conversation {ticket.conversationId}
            </p>
          )}
          <Button
            variant="outline"
            disabled={pending}
            onClick={() => void reload()}
          >
            Reload ticket
          </Button>
        </aside>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {conflict && (
        <p className="text-xs text-muted-foreground">
          Your edits are still in the form. Reloading replaces them with the
          latest saved values.
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-primary">
          {notice}
        </p>
      )}
    </div>
  );
}
