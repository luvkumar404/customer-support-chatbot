import Link from "next/link";
import { ShieldCheck } from "lucide-react";
export function AccessDenied() {
  return (
    <section className="mx-auto max-w-lg rounded-xl border border-border bg-card p-10 text-center">
      <ShieldCheck size={32} className="mx-auto text-primary" />
      <h1 className="mt-5 text-2xl font-semibold">Access restricted</h1>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        Your role doesn’t have access to this area. Contact your organization
        owner if you need additional permissions.
      </p>
      <Link
        href="/dashboard"
        className="mt-6 inline-block text-sm font-medium text-primary"
      >
        Back to overview
      </Link>
    </section>
  );
}
