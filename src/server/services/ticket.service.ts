import { authorize } from "@/lib/authorization";
import { AppError } from "@/lib/errors";
import { TicketRepository } from "@/server/repositories/ticket.repository";
import { identityRepository } from "@/server/repositories/identity.repository";
import {
  ticketListSchema,
  createTicketSchema,
  updateTicketSchema,
  ticketNoteSchema,
  contactTicketSchema,
} from "@/schemas/tickets";
import { authenticateWidget } from "@/server/services/widget.service";
import {
  getLiveSnapshot,
  agentPrincipal,
} from "@/server/services/live.service";
import type { Actor } from "@/types/auth";
import type { TicketSummary, TicketDetail } from "@/types/tickets";
function summarize(
  ticket:
    | Awaited<ReturnType<TicketRepository["find"]>>
    | Awaited<ReturnType<TicketRepository["list"]>>["items"][number],
): TicketSummary {
  return {
    id: ticket.id,
    subject: ticket.subject,
    status: ticket.status,
    priority: ticket.priority,
    assigneeId: ticket.assigneeId,
    assignee: ticket.assignee
      ? { id: ticket.assignee.id, name: ticket.assignee.user.name }
      : null,
    conversationId: ticket.conversationId,
    version: ticket.version,
    origin: ticket.origin,
    managedByHandoff: ticket.managedByHandoff,
    createdAt: ticket.createdAt.toISOString(),
    updatedAt: ticket.updatedAt.toISOString(),
  };
}
async function context(actor: Actor) {
  authorize(actor, "tickets:manage", { organizationId: actor.organizationId });
  const member = await identityRepository.membership(
    actor.userId,
    actor.organizationId,
  );
  if (!member || member.id !== actor.membershipId)
    throw new AppError(401, "Your workspace access has changed.");
  authorize({ ...actor, role: member.role }, "tickets:manage", {
    organizationId: actor.organizationId,
  });
  return {
    repo: new TicketRepository(actor.organizationId),
    stamp: { actorId: member.id, actorName: member.user.name },
  };
}
export async function listTickets(actor: Actor, input: unknown) {
  const { repo } = await context(actor);
  const result = await repo.list(
    ticketListSchema.parse(input),
    actor.membershipId,
  );
  return { ...result, items: result.items.map(summarize) };
}
export async function ticketChoices(actor: Actor) {
  const { repo } = await context(actor);
  const [members, conversations] = await Promise.all([
    repo.choices(),
    repo.conversations(),
  ]);
  return {
    members: members.map((m) => ({ id: m.id, name: m.user.name })),
    conversations,
  };
}
export async function getTicket(
  actor: Actor,
  id: string,
): Promise<TicketDetail> {
  const { repo } = await context(actor);
  const ticket = await repo.find(id);
  const [activity, thread] = await Promise.all([
    repo.events(id),
    ticket.conversationId
      ? getLiveSnapshot(agentPrincipal(actor), ticket.conversationId)
      : Promise.resolve(null),
  ]);
  return {
    ...summarize(ticket),
    contact: ticket.conversation?.customer ?? null,
    activity: {
      ...activity,
      items: activity.items.map((e) => ({
        ...e,
        createdAt: e.createdAt.toISOString(),
      })),
    },
    thread,
  };
}
export async function getTicketEvents(
  actor: Actor,
  id: string,
  before?: string,
) {
  return (await context(actor)).repo.events(id, before);
}
export async function createTicket(actor: Actor, input: unknown) {
  const { repo, stamp } = await context(actor);
  const id = await repo.create(createTicketSchema.parse(input), stamp);
  return getTicket(actor, id);
}
export async function updateTicket(actor: Actor, id: string, input: unknown) {
  const { repo, stamp } = await context(actor);
  await repo.update(id, updateTicketSchema.parse(input), stamp);
  return getTicket(actor, id);
}
export async function addTicketNote(actor: Actor, id: string, input: unknown) {
  const { repo, stamp } = await context(actor);
  await repo.note(id, ticketNoteSchema.parse(input), stamp);
  return getTicket(actor, id);
}
export async function requestTicketFollowUp(token: string, input: unknown) {
  const claims = await authenticateWidget(token);
  return new TicketRepository(claims.organizationId).contact(
    claims.customerId,
    contactTicketSchema.parse(input),
  );
}
