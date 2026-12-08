import { requireDashboardSession } from "@/lib/session";
import { can } from "@/lib/authorization";
import { AccessDenied } from "@/components/dashboard/access-denied";
import { TestChat } from "@/components/dashboard/test-chat";
import { getChatSettings, listChats } from "@/server/services/chat.service";

export default async function TestChatPage() {
  const session = await requireDashboardSession();
  const org = session.organization!;
  if (!can(org.role, "chat:test")) return <AccessDenied />;
  const actor = {
    userId: session.user.id,
    membershipId: org.membershipId,
    organizationId: org.id,
    role: org.role,
  };
  const [settings, chats] = await Promise.all([
    getChatSettings(actor),
    listChats(actor),
  ]);
  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <p className="text-xs text-muted-foreground">
          Preview your support assistant
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">
          Test chat
        </h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Ask about your ready knowledge sources. Answers include references so
          you can check the evidence.
        </p>
      </div>
      <TestChat
        key={org.id}
        initialOrder={settings.providerOrder}
        initialChats={chats.map((c) => ({
          id: c.id,
          createdAt: c.createdAt.toISOString(),
        }))}
      />
    </div>
  );
}
