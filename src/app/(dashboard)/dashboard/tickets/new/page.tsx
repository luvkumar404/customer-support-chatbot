import Link from "next/link";
import { requireDashboardActor } from "@/lib/session";
import { ticketChoices } from "@/server/services/ticket.service";
import { TicketCreate } from "@/components/dashboard/ticket-create";
export default async function NewTicketPage({
  searchParams,
}: {
  searchParams: Promise<{ conversationId?: string }>;
}) {
  const actor = await requireDashboardActor();
  const choices = await ticketChoices(actor);
  const query = await searchParams;
  const id =
    typeof query.conversationId === "string" &&
    query.conversationId.length <= 100
      ? query.conversationId
      : "";
  return (
    <div className="space-y-6">
      <Link
        href="/dashboard/tickets"
        className="text-sm text-primary underline"
      >
        All tickets
      </Link>
      <h1 className="text-3xl font-semibold tracking-tight">New ticket</h1>
      <TicketCreate choices={choices} initialConversationId={id} />
    </div>
  );
}
