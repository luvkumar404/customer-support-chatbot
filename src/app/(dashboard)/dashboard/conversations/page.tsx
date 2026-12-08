import { requireDashboardSession } from "@/lib/session";
import { getLiveEnv } from "@/lib/live-env";
import { inbox, agentPrincipal } from "@/server/services/live.service";
import { ConversationsInbox } from "@/components/dashboard/conversations-inbox";
export default async function ConversationsPage({
  searchParams,
}: {
  searchParams: Promise<{ conversationId?: string }>;
}) {
  const query = await searchParams;
  const session = await requireDashboardSession();
  const org = session.organization!;
  const actor = {
    userId: session.user.id,
    membershipId: org.membershipId,
    organizationId: org.id,
    role: org.role,
  };
  const initial = await inbox(agentPrincipal(actor));
  return (
    <div className="space-y-7">
      <div>
        <p className="text-xs text-muted-foreground">
          Your team&apos;s support desk
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Conversations
        </h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Go online to receive handoffs, reply to customers, and return
          conversations to the assistant when you are ready.
        </p>
      </div>
      <ConversationsInbox
        key={actor.organizationId}
        initial={initial}
        url={getLiveEnv().SOCKET_PUBLIC_URL}
        isAdmin={actor.role !== "AGENT"}
        initialSelectedId={
          typeof query.conversationId === "string" &&
          query.conversationId.length <= 100
            ? query.conversationId
            : ""
        }
      />
    </div>
  );
}
