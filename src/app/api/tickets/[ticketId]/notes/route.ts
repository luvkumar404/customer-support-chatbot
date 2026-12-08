import { api, assertSameOrigin, readJson } from "@/lib/api";
import { requireActor } from "@/lib/session";
import { ticketNoteSchema } from "@/schemas/tickets";
import { addTicketNote } from "@/server/services/ticket.service";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ ticketId: string }> },
) {
  return api(async () => {
    assertSameOrigin(request);
    return addTicketNote(
      await requireActor(),
      (await params).ticketId,
      await readJson(request, ticketNoteSchema, 32768),
    );
  }, 201);
}
