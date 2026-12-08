import { api, assertSameOrigin, readJson } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { createTicketSchema, ticketListSchema } from "@/schemas/tickets";
import { listTickets, createTicket } from "@/server/services/ticket.service";
export async function GET(request: Request) {
  return api(async () =>
    listTickets(
      await requireActor(),
      ticketListSchema.parse(
        Object.fromEntries(new URL(request.url).searchParams),
      ),
    ),
  );
}
export async function POST(request: Request) {
  return api(async () => {
    assertSameOrigin(request);
    return createTicket(
      await requireActor(),
      await readJson(request, createTicketSchema, 32768),
    );
  }, 201);
}
