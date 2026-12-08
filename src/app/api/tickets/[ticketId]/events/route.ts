import { api } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { ticketEventsSchema } from "@/schemas/tickets";
import { getTicketEvents } from "@/server/services/ticket.service";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ ticketId: string }> },
) {
  return api(async () => {
    const input = ticketEventsSchema.parse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    return getTicketEvents(
      await requireActor(),
      (await params).ticketId,
      input.before,
    );
  });
}
