import { requireDashboardSession } from "@/lib/session";
import { can } from "@/lib/authorization";
import { getAuthEnv } from "@/lib/env";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { WidgetSettings } from "@/components/dashboard/widget-settings";
import { getWidgetSettings } from "@/server/services/widget.service";
export default async function WidgetSettingsPage() {
  const session = await requireDashboardSession();
  const org = session.organization!;
  if (!can(org.role, "organization:update")) return <AccessDenied />;
  const data = await getWidgetSettings({
    userId: session.user.id,
    membershipId: org.membershipId,
    organizationId: org.id,
    role: org.role,
  });
  return (
    <div className="max-w-5xl space-y-7">
      <div>
        <p className="text-xs text-muted-foreground">Support on your website</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Website widget
        </h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Match your brand, choose where your assistant can appear, and copy
          your embed code.
        </p>
      </div>
      <section className="rounded-xl border bg-card p-7">
        <WidgetSettings
          initial={data.settings}
          widgetKey={data.key}
          appOrigin={new URL(getAuthEnv().AUTH_URL).origin}
        />
      </section>
    </div>
  );
}
