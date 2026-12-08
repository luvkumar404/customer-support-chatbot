import Link from "next/link";
import { requireDashboardActor } from "@/lib/session";
import { listTickets, ticketChoices } from "@/server/services/ticket.service";
import { TicketListView } from "@/components/dashboard/ticket-list";
import { Button } from "@/components/ui/button";
export default async function TicketsPage() {
  const actor = await requireDashboardActor();
  const [initial, choices] = await Promise.all([
    listTickets(actor, {}),
    ticketChoices(actor),
  ]);
  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-muted-foreground">
            Follow through on every request
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">
            Tickets
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Manage follow-ups, assign ownership, and keep a clear record of the
            work.
          </p>
        </div>
        <Button asChild>
          <Link href="/dashboard/tickets/new">New ticket</Link>
        </Button>
      </div>
      <TicketListView initial={initial} choices={choices} />
    </div>
  );
}
