import type { Prisma, Ticket, TicketStatus } from "@/generated/prisma/client";
type Tx = Prisma.TransactionClient;
export type TicketActor = { actorId: string | null; actorName: string };
export const systemTicketActor: TicketActor = {
  actorId: null,
  actorName: "System",
};
export async function recordTicketEvent(
  tx: Tx,
  organizationId: string,
  ticketId: string,
  type:
    | "CREATED"
    | "SUBJECT_CHANGED"
    | "STATUS_CHANGED"
    | "PRIORITY_CHANGED"
    | "ASSIGNEE_CHANGED"
    | "NOTE_ADDED"
    | "CONTACT_RECEIVED",
  actor: TicketActor,
  payload: Prisma.InputJsonValue = {},
  extra: { body?: string; requestId?: string; requestHash?: string } = {},
) {
  return tx.ticketEvent.create({
    data: { organizationId, ticketId, type, ...actor, payload, ...extra },
  });
}
type TicketChanges = Partial<
  Pick<
    Ticket,
    "subject" | "status" | "priority" | "assigneeId" | "managedByHandoff"
  >
>;
export async function applyTicketChanges(
  tx: Tx,
  ticket: Ticket,
  data: TicketChanges,
  actor: TicketActor,
) {
  const fields = ["subject", "status", "priority", "assigneeId"] as const;
  const changed = fields.filter(
    (field) => data[field] !== undefined && data[field] !== ticket[field],
  );
  if (
    !changed.length &&
    (data.managedByHandoff === undefined ||
      data.managedByHandoff === ticket.managedByHandoff)
  )
    return ticket;
  const types = {
    subject: "SUBJECT_CHANGED",
    status: "STATUS_CHANGED",
    priority: "PRIORITY_CHANGED",
    assigneeId: "ASSIGNEE_CHANGED",
  } as const;
  for (const field of changed) {
    const payload: Record<string, string | null> = {
      from: ticket[field],
      to: data[field] as string | null,
    };
    if (field === "assigneeId") {
      for (const [side, id] of [
        ["from", ticket.assigneeId],
        ["to", data.assigneeId],
      ] as const) {
        const member = id
          ? await tx.membership.findFirst({
              where: { id, organizationId: ticket.organizationId },
              select: { user: { select: { name: true } } },
            })
          : null;
        payload[`${side}Name`] = member?.user.name ?? null;
      }
    }
    await recordTicketEvent(
      tx,
      ticket.organizationId,
      ticket.id,
      types[field],
      actor,
      payload,
    );
  }
  return tx.ticket.update({
    where: {
      id_organizationId: {
        id: ticket.id,
        organizationId: ticket.organizationId,
      },
    },
    data: { ...data, version: { increment: 1 } },
  });
}
export async function ensureOfflineTicket(
  tx: Tx,
  organizationId: string,
  conversationId: string,
) {
  const existing = await tx.ticket.findFirst({
    where: { organizationId, conversationId },
  });
  if (existing)
    return syncHandoffTicket(tx, organizationId, conversationId, "OPEN", null);
  const ticket = await tx.ticket.create({
    data: {
      organizationId,
      conversationId,
      subject: "Customer waiting for human support",
      origin: "OFFLINE",
      managedByHandoff: true,
    },
  });
  await recordTicketEvent(
    tx,
    organizationId,
    ticket.id,
    "CREATED",
    systemTicketActor,
    { origin: "OFFLINE", status: "OPEN", priority: "NORMAL" },
  );
  return ticket;
}
export async function syncHandoffTicket(
  tx: Tx,
  organizationId: string,
  conversationId: string,
  status: TicketStatus,
  assigneeId?: string | null,
  actor: TicketActor = systemTicketActor,
) {
  const ticket = await tx.ticket.findFirst({
    where: {
      organizationId,
      conversationId,
      managedByHandoff: true,
      status: { in: ["OPEN", "PENDING"] },
    },
  });
  if (!ticket) return null;
  return applyTicketChanges(
    tx,
    ticket,
    { status, ...(assigneeId !== undefined ? { assigneeId } : {}) },
    actor,
  );
}
