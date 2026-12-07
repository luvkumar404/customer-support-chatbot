import {
  ArrowRight,
  Check,
  Circle,
  Command,
  Headphones,
  Layers,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import { SystemHealth } from "@/components/dashboard/system-health";
import { Button } from "@/components/ui/button";
import Link from "next/link";

const phases = [
  [
    "01",
    "Authentication & organizations",
    "Secure accounts, tenant isolation, and team roles.",
  ],
  ["02", "Knowledge & AI", "Turn your documents into grounded, cited answers."],
  [
    "03",
    "Conversations & handoff",
    "Connect your widget to your human support team.",
  ],
  [
    "04",
    "Tickets & insights",
    "Track every issue and understand your support.",
  ],
];

export default function SetupPage() {
  return (
    <div className="min-h-screen">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-18 max-w-6xl items-center justify-between px-6 lg:px-10">
          <Link
            href="/"
            aria-label="Relay home"
            className="flex items-center gap-2.5 text-xl font-bold tracking-tight"
          >
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-primary text-white">
              <Layers size={19} />
            </span>
            relay
            <span className="ml-3 hidden border-l border-border pl-4 text-xs font-normal tracking-normal text-muted-foreground sm:block">
              Customer support, connected.
            </span>
          </Link>
          <span className="flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-xs text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            Development workspace
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-6 py-12 lg:px-10 lg:py-16">
        <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary">
          <Command size={14} />
          Platform setup
        </div>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Great support starts here.
        </h1>
        <p className="mt-4 max-w-xl text-base leading-7 text-muted-foreground">
          A home for your knowledge, conversations, and team. We’re laying the
          foundation for a more connected customer experience.
        </p>
        <div className="mt-10 grid items-start gap-6 lg:grid-cols-[1.6fr_1fr]">
          <div className="space-y-6">
            <section className="overflow-hidden rounded-xl border border-[#d7e4dd] bg-[#edf4ef] p-6 sm:p-8">
              <div className="flex items-center gap-2 text-xs font-semibold text-primary">
                <span className="grid h-6 w-6 place-items-center rounded-full bg-white">
                  <Terminal size={13} />
                </span>
                PHASE 0 · FOUNDATION
              </div>
              <h2 className="mt-5 text-xl font-semibold">
                The starting point for your platform
              </h2>
              <p className="mt-3 max-w-md text-sm leading-6 text-[#566a60]">
                Next.js powers the application. PostgreSQL stores your data.
                Redis prepares the platform for caching and background jobs.
              </p>
              <div className="mt-6 flex flex-wrap gap-x-5 gap-y-3 text-xs text-primary">
                {["App Router", "Strict TypeScript", "Health monitoring"].map(
                  (x) => (
                    <span key={x} className="flex items-center gap-1.5">
                      <Check size={14} />
                      {x}
                    </span>
                  ),
                )}
              </div>
            </section>
            <SystemHealth />
            <section
              id="local-setup"
              className="rounded-xl border border-border bg-card p-6"
            >
              <h2 className="font-semibold">Run your local workspace</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                With Docker Desktop running, start all foundation services:
              </p>
              <pre className="mt-4 overflow-x-auto rounded-lg bg-[#202c29] p-4 text-sm text-[#dbece4]">
                <code>docker compose up --build</code>
              </pre>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">
                Compose supplies local development settings and applies database
                migrations automatically. See README.md for native development
                and verification commands.
              </p>
            </section>
          </div>
          <aside className="space-y-6">
            <section className="rounded-xl border border-border bg-card p-6">
              <div className="flex items-center gap-2">
                <Sparkles size={17} className="text-primary" />
                <h2 className="font-semibold">What’s ahead</h2>
              </div>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                Built in stages, verified at every step.
              </p>
              <div className="mt-6 space-y-6">
                {phases.map(([number, title, description]) => (
                  <div key={number} className="flex gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground">
                      {number}
                    </span>
                    <div>
                      <h3 className="text-sm font-medium">{title}</h3>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">
                        {description}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-6 border-t border-border pt-4 text-xs text-muted-foreground">
                Upcoming features are not enabled yet.
              </div>
            </section>
            <section className="rounded-xl border border-border p-6">
              <ShieldCheck size={23} className="text-primary" />
              <h2 className="mt-4 text-sm font-semibold">Designed for trust</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                Tenant isolation and service-level permissions are required
                before customer data enters the platform.
              </p>
              <Button asChild variant="outline" size="sm" className="mt-5">
                <a href="#local-setup">
                  Get started
                  <ArrowRight size={14} />
                </a>
              </Button>
            </section>
          </aside>
        </div>
        <footer className="mt-12 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-6 text-xs text-muted-foreground">
          <span className="flex items-center gap-2">
            <Headphones size={14} />A little intelligence. A lot of human.
          </span>
          <span className="flex items-center gap-2">
            <MessageSquare size={13} />
            Customer Support Platform
            <Circle size={3} fill="currentColor" />
            v0.1.0
          </span>
        </footer>
      </main>
    </div>
  );
}
