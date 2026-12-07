import { requireDashboardSession } from "@/lib/session";
import { can } from "@/lib/authorization";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { SettingsForm } from "@/components/dashboard/settings-form";
export default async function SettingsPage() {
  const session = await requireDashboardSession();
  if (!can(session.organization!.role, "organization:update"))
    return <AccessDenied />;
  return (
    <div>
      <p className="text-xs text-muted-foreground">Workspace preferences</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">Settings</h1>
      <p className="mt-3 text-sm text-muted-foreground">
        Make this workspace your own.
      </p>
      <section className="mt-8 rounded-xl border border-border bg-card p-7">
        <h2 className="mb-6 font-semibold">Organization details</h2>
        <SettingsForm
          name={session.organization!.name}
          slug={session.organization!.slug}
        />
      </section>
    </div>
  );
}
