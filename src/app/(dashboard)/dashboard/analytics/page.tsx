import { requireDashboardActor } from "@/lib/session";
import { authorize } from "@/lib/authorization";
import { AnalyticsDashboard } from "@/components/dashboard/analytics";
export default async function AnalyticsPage() {
  const actor = await requireDashboardActor();
  authorize(actor, "analytics:read", { organizationId: actor.organizationId });
  return (
    <div className="space-y-7">
      <h1 className="text-3xl font-semibold">Analytics</h1>
      <AnalyticsDashboard />
    </div>
  );
}
