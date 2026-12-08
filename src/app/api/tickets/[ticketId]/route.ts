import { api, assertSameOrigin, readJson } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { updateTicketSchema } from "@/schemas/tickets";
import { getTicket, updateTicket } from "@/server/services/ticket.service";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ ticketId: string }> },
) {
  return api(async () =>
    getTicket(await requireActor(), (await params).ticketId),
  );
}
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ ticketId: string }> },
) {
  return api(async () => {
    assertSameOrigin(request);
    return updateTicket(
      await requireActor(),
      (await params).ticketId,
      await readJson(request, updateTicketSchema),
    );
  });
}
