import { notFound } from "next/navigation";
import { AppError } from "@/lib/errors";
import { requireDashboardActor } from "@/lib/session";
import { getTicket, ticketChoices } from "@/server/services/ticket.service";
import { TicketDetailView } from "@/components/dashboard/ticket-detail";
export default async function TicketPage({
  params,
}: {
  params: Promise<{ ticketId: string }>;
}) {
  const actor = await requireDashboardActor();
  const { ticketId } = await params;
  let initial;
  try {
    initial = await getTicket(actor, ticketId);
  } catch (error) {
    if (error instanceof AppError && error.status === 404) notFound();
    throw error;
  }
  const choices = await ticketChoices(actor);
  return (
    <div className="max-w-6xl space-y-6">
      <div>
        <p className="text-xs text-muted-foreground">Ticket workspace</p>
        <h1 className="mt-2 break-words text-3xl font-semibold tracking-tight">
          {initial.subject}
        </h1>
      </div>
      <TicketDetailView key={initial.id} initial={initial} choices={choices} />
    </div>
  );
}
