import { api, readJson } from "@/lib/api";
import { widgetRequest } from "@/lib/widget-request";
import { contactTicketSchema } from "@/schemas/tickets";
import { requestTicketFollowUp } from "@/server/services/ticket.service";
export async function POST(request: Request) {
  return api(async () =>
    requestTicketFollowUp(
      await widgetRequest(request, "chat"),
      await readJson(request, contactTicketSchema),
    ),
  );
}
