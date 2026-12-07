"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, RefreshCw, Database, Layers } from "lucide-react";
import { Button } from "@/components/ui/button";

type Health = {
  status: string;
  checks: { database: string; redis: string };
  timestamp: string;
};

export function SystemHealth() {
  const [health, setHealth] = useState<Health | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/health", {
      cache: "no-store",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    })
      .then(async (response) => {
        const data: Health = await response.json();
        if (!data.checks) throw new Error("Invalid health response");
        return data;
      })
      .then((data) => {
        if (controller.signal.aborted) return;
        setHealth(data);
        setError(false);
        setLoading(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setHealth(null);
        setError(true);
        setLoading(false);
      });
    return () => controller.abort();
  }, [refreshCount]);

  return (
    <section
      className="rounded-xl border border-border bg-card p-6"
      aria-labelledby="system-title"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="system-title" className="font-semibold">
            System health
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Live checks against your local infrastructure.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setLoading(true);
            setRefreshCount((count) => count + 1);
          }}
          disabled={loading}
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          Refresh
        </Button>
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2" aria-live="polite">
        {[
          {
            key: "database" as const,
            label: "PostgreSQL + pgvector",
            detail: "Database & vector search",
            icon: Database,
          },
          {
            key: "redis" as const,
            label: "Redis",
            detail: "Cache & job infrastructure",
            icon: Layers,
          },
        ].map(({ key, label, detail, icon: Icon }) => {
          const up = health?.checks[key] === "up";
          return (
            <div key={key} className="rounded-lg border border-border p-4">
              <div className="flex items-center justify-between">
                <Icon size={20} className="text-muted-foreground" />
                <span
                  className={`rounded-full px-2 py-1 text-xs ${loading ? "bg-muted text-muted-foreground" : up ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}
                >
                  {loading ? "Checking…" : up ? "Connected" : "Unavailable"}
                </span>
              </div>
              <p className="mt-4 text-sm font-medium">{label}</p>
              <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
            </div>
          );
        })}
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>
          {loading
            ? "Checking services…"
            : error
              ? "Health endpoint unavailable. Check app logs."
              : health?.status === "ok"
                ? "All foundation services are healthy."
                : "Start the local stack to connect all services."}
        </span>
        <a
          href="/api/health"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-primary hover:underline"
        >
          View health API
          <ArrowUpRight size={13} />
        </a>
      </div>
    </section>
  );
}
