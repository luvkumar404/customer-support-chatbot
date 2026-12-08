"use client";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { TicketList, TicketChoices } from "@/types/tickets";
export function TicketListView({
  initial,
  choices,
}: {
  initial: TicketList;
  choices: TicketChoices;
}) {
  const [data, setData] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [assignee, setAssignee] = useState("");
  async function load(page: number) {
    setPending(true);
    setError("");
    const params = new URLSearchParams({ page: String(page), limit: "25" });
    for (const [key, value] of Object.entries({
      q: query,
      status,
      priority,
      assignee,
    }))
      if (value) params.set(key, value);
    try {
      const response = await fetch(`/api/tickets?${params}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setData(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load tickets.");
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="space-y-5">
      <form
        className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          void load(1);
        }}
      >
        <label className="form-label">
          Search tickets
          <input
            className="field"
            maxLength={200}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Subject, ticket ID, contact, or note"
          />
        </label>
        <label className="form-label">
          Status
          <select
            aria-label="Status filter"
            className="field"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All statuses</option>
            {["OPEN", "PENDING", "RESOLVED", "CLOSED"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="form-label">
          Priority
          <select
            aria-label="Priority filter"
            className="field"
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
          >
            <option value="">All priorities</option>
            {["LOW", "NORMAL", "HIGH", "URGENT"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="form-label">
          Assignee
          <select
            aria-label="Assignee filter"
            className="field"
            value={assignee}
            onChange={(e) => setAssignee(e.target.value)}
          >
            <option value="">Anyone</option>
            <option value="me">Assigned to me</option>
            <option value="unassigned">Unassigned</option>
            {choices.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <Button className="self-end" disabled={pending}>
          Apply filters
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Workspace tickets</caption>
          <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
            <tr>
              {["Ticket", "Status", "Priority", "Assignee", "Updated"].map(
                (h) => (
                  <th key={h} className="px-5 py-4 font-medium">
                    {h}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {data.items.map((t) => (
              <tr key={t.id} className="border-b last:border-0">
                <td className="min-w-60 px-5 py-4">
                  <Link
                    href={`/dashboard/tickets/${t.id}`}
                    className="font-semibold text-primary hover:underline"
                  >
                    {t.subject}
                  </Link>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {t.id} · {t.origin.toLowerCase()}
                  </span>
                </td>
                <td className="px-5 py-4">{t.status}</td>
                <td className="px-5 py-4">{t.priority}</td>
                <td className="px-5 py-4">
                  {t.assignee?.name ?? "Unassigned"}
                </td>
                <td className="whitespace-nowrap px-5 py-4 text-xs text-muted-foreground">
                  {t.updatedAt.replace("T", " ").slice(0, 16)} UTC
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data.items.length && (
          <p className="p-10 text-center text-sm text-muted-foreground">
            No tickets match these filters.
          </p>
        )}
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <p>
          {data.total} tickets · Page {data.page}
        </p>
        <div className="flex gap-3">
          <Button
            variant="outline"
            disabled={pending || data.page <= 1}
            onClick={() => void load(data.page - 1)}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            disabled={pending || data.page * data.limit >= data.total}
            onClick={() => void load(data.page + 1)}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
