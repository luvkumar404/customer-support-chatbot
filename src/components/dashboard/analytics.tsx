"use client";
import { useEffect, useState } from "react";
import { defaultAnalyticsRange } from "@/schemas/analytics";
import type { AnalyticsResult } from "@/types/analytics";
const percent = (n: number | null) =>
  n === null ? "—" : `${(n * 100).toFixed(1)}%`;
const seconds = (n: number | null) => (n === null ? "—" : `${n.toFixed(1)} s`);
export function AnalyticsDashboard() {
  const [range, setRange] = useState(defaultAnalyticsRange);
  const [applied, setApplied] = useState(range);
  const [result, setResult] = useState<AnalyticsResult | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const response = await fetch(
          `/api/analytics?${new URLSearchParams(applied)}`,
          { signal: controller.signal },
        );
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "Could not load analytics.");
        setResult(data);
        setError("");
        timer = setTimeout(
          () => void load(),
          data.status === "pending" ? 3000 : 60000,
        );
      } catch (e) {
        if (!controller.signal.aborted)
          setError(
            e instanceof Error ? e.message : "Could not load analytics.",
          );
      }
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [applied]);
  const p = result?.payload;
  const cards = p
    ? [
        ["Conversations", p.conversations],
        ["Closed conversations", p.closed],
        ["AI resolution rate", percent(p.aiResolutionRate)],
        ["Handoff rate", percent(p.handoffRate)],
        ["Average first response", seconds(p.averageFirstResponseSeconds)],
        ["Average resolution", seconds(p.averageResolutionSeconds)],
        ["Tickets created", p.ticketVolume],
        ["Current backlog · all dates", p.currentBacklog],
        [
          "CSAT average",
          p.csat.average === null ? "—" : `${p.csat.average.toFixed(2)} / 5`,
        ],
        ["CSAT responses", p.csat.responses],
        ["Positive CSAT (4–5)", percent(p.csat.positiveRate)],
      ]
    : [];
  return (
    <div className="space-y-6">
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setResult(null);
          setError("");
          setApplied({ ...range });
        }}
      >
        <label className="form-label">
          From (UTC)
          <input
            className="field"
            type="date"
            required
            value={range.from}
            onChange={(e) => setRange({ ...range, from: e.target.value })}
          />
        </label>
        <label className="form-label">
          To (UTC)
          <input
            className="field"
            type="date"
            required
            value={range.to}
            onChange={(e) => setRange({ ...range, to: e.target.value })}
          />
        </label>
        <button className="rounded-lg bg-primary px-4 py-2 text-white">
          Apply dates
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {!result && !error && <p role="status">Loading analytics…</p>}
      {result?.status === "pending" && (
        <p role="status">
          The worker is preparing this report. It will appear here
          automatically.
        </p>
      )}
      {result?.generatedAt && (
        <p className="text-xs text-muted-foreground">
          Updated {new Date(result.generatedAt).toLocaleString()}
        </p>
      )}
      {p && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {cards.map(([label, value]) => (
              <div key={label} className="rounded-xl border bg-white p-5">
                <p className="text-xs text-muted-foreground">{label}</p>
                <p className="mt-3 text-2xl font-semibold">{value}</p>
              </div>
            ))}
          </div>
          <section className="rounded-xl border bg-white p-5">
            <h2 className="font-semibold">Daily customer conversations</h2>
            <div className="mt-5 max-h-80 space-y-2 overflow-auto">
              {p.daily.map((d) => (
                <div key={d.date} className="flex items-center gap-3 text-xs">
                  <span className="w-24 shrink-0">{d.date}</span>
                  <div
                    className="h-4 rounded bg-primary"
                    style={{
                      width: `${(d.conversations / Math.max(1, ...p.daily.map((r) => r.conversations))) * 70}%`,
                    }}
                  />
                  <span>{d.conversations}</span>
                </div>
              ))}
            </div>
          </section>
          <section className="overflow-x-auto rounded-xl border bg-white p-5">
            <h2 className="font-semibold">Completed AI generation usage</h2>
            <table className="mt-4 w-full text-left text-sm">
              <thead>
                <tr>
                  {[
                    "Provider / model",
                    "Calls",
                    "Input tokens",
                    "Output tokens",
                    "Unknown token calls",
                    "Known cost (USD)",
                    "Unpriced calls",
                  ].map((h) => (
                    <th key={h} className="p-2">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {p.usage.map((u) => (
                  <tr key={`${u.provider}:${u.model}`}>
                    <td className="p-2">
                      {u.provider} / {u.model}
                    </td>
                    {[
                      u.calls,
                      u.tokensIn,
                      u.tokensOut,
                      u.unknownTokens,
                      `$${u.knownCostUsd.toFixed(6)}`,
                      u.unpricedCalls,
                    ].map((v, i) => (
                      <td key={i} className="p-2">
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {!p.usage.length && (
              <p className="mt-3 text-sm">
                No completed generations in this range.
              </p>
            )}
          </section>
        </>
      )}
      <p className="text-xs leading-relaxed text-muted-foreground">
        Conversation metrics use customer conversations created within the
        selected inclusive UTC dates. AI resolution is AI-only closures divided
        by all closed conversations; handoff rate counts conversations ever
        handed off. Response and resolution averages use recorded timestamps
        only. CSAT uses rating submission dates. Backlog is the current count of
        open and pending tickets across all dates. Usage includes admin test
        chats and excludes embeddings, failed calls and cancelled generations.
        Known cost is a partial total when calls are unpriced.
      </p>
    </div>
  );
}
