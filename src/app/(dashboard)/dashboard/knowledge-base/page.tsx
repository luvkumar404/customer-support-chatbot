import { requireDashboardSession } from "@/lib/session";
import { can } from "@/lib/authorization";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { KnowledgeManager } from "@/components/dashboard/knowledge-manager";
import { listKnowledgeSources } from "@/server/services/knowledge.service";

export default async function KnowledgePage() {
  const session = await requireDashboardSession();
  const org = session.organization!;
  if (!can(org.role, "knowledge:manage")) return <AccessDenied />;
  const data = await listKnowledgeSources({
    userId: session.user.id,
    membershipId: org.membershipId,
    organizationId: org.id,
    role: org.role,
  });
  return (
    <div>
      <p className="text-xs text-muted-foreground">
        Your team’s shared knowledge
      </p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight">
        Knowledge base
      </h1>
      <p className="mb-8 mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
        Bring your product guides, policies, and answers together. We’ll turn
        your documents into searchable passages, ready for AI support.
      </p>
      <KnowledgeManager key={org.id} initial={data} />
    </div>
  );
}
