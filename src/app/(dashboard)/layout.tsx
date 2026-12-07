import Link from "next/link";
import { Layers, ShieldCheck } from "lucide-react";
import { requireDashboardSession } from "@/lib/session";
import { identityRepository } from "@/server/repositories/identity.repository";
import { DashboardNav } from "@/components/dashboard/dashboard-nav";
import { AccountMenu } from "@/components/dashboard/account-menu";
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireDashboardSession();
  const organization = session.organization!;
  const memberships = await identityRepository.organizations(session.user.id);
  return (
    <div className="min-h-screen lg:pl-60">
      <aside className="flex flex-col bg-[#193f33] p-5 text-white lg:fixed lg:inset-y-0 lg:left-0 lg:w-60">
        <Link
          href="/dashboard"
          className="mb-8 flex items-center gap-2.5 px-3 pt-2 text-2xl font-bold tracking-tight"
        >
          <Layers size={26} />
          relay
        </Link>
        <DashboardNav role={organization.role} />
        <div className="mt-8 border-t border-white/10 px-3 pt-5 lg:mt-auto">
          <p className="truncate text-sm font-medium">{session.user.name}</p>
          <p className="mb-4 mt-1 text-[10px] font-semibold uppercase tracking-widest text-white/45">
            {organization.role}
          </p>
          <AccountMenu
            currentId={organization.id}
            organizations={memberships.map(
              (membership) => membership.organization,
            )}
          />
        </div>
      </aside>
      <div>
        <header className="flex min-h-18 flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-6 py-4 lg:px-10">
          <div className="flex items-center gap-3 text-sm">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#edf4ef] font-semibold text-primary">
              {organization.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="font-medium">{organization.name}</span>
            <span className="rounded-full bg-muted px-2 py-1 text-[10px] text-muted-foreground">
              Workspace
            </span>
          </div>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck size={14} className="text-primary" />
            Private workspace
          </span>
        </header>
        <main className="mx-auto max-w-6xl px-6 py-9 lg:p-10">{children}</main>
      </div>
    </div>
  );
}
