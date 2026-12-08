import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { TenantRepository } from "@/server/repositories/tenant.repository";
import { AppError } from "@/lib/errors";
import {
  applyTicketChanges,
  recordTicketEvent,
  type TicketActor,
} from "@/server/repositories/ticket-events.repository";
import type {
  TicketListInput,
  CreateTicketInput,
  UpdateTicketInput,
  ContactTicketInput,
} from "@/schemas/tickets";
type Tx = Prisma.TransactionClient;
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const memberSelect = { id: true, user: { select: { name: true } } } as const;
export class TicketRepository extends TenantRepository {
  private async lock(tx: Tx) {
    await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${this.organizationId} FOR UPDATE`;
  }
  private async member(tx: Tx, id: string | null) {
    if (
      id &&
      !(await tx.membership.findFirst({
        where: this.scope({ id }),
        select: { id: true },
      }))
    )
      throw new AppError(404, "Assignee not found in this workspace.");
  }
  async list(input: TicketListInput, membershipId: string) {
    const assigneeId =
      input.assignee === "me"
        ? membershipId
        : input.assignee === "unassigned"
          ? null
          : input.assignee;
    const where = this.scope({
      ...(input.status ? { status: input.status } : {}),
      ...(input.priority ? { priority: input.priority } : {}),
      ...(assigneeId !== undefined ? { assigneeId } : {}),
      ...(input.q
        ? {
            OR: [
              { subject: { contains: input.q, mode: "insensitive" as const } },
              { id: { contains: input.q, mode: "insensitive" as const } },
              {
                conversation: {
                  customer: {
                    OR: [
                      {
                        email: {
                          contains: input.q,
                          mode: "insensitive" as const,
                        },
                      },
                      {
                        name: {
                          contains: input.q,
                          mode: "insensitive" as const,
                        },
                      },
                    ],
                  },
                },
              },
              {
                events: {
                  some: {
                    organizationId: this.organizationId,
                    body: { contains: input.q, mode: "insensitive" as const },
                  },
                },
              },
            ],
          }
        : {}),
    });
    const [items, total] = await this.db.$transaction([
      this.db.ticket.findMany({
        where,
        include: { assignee: { select: memberSelect } },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
        skip: (input.page - 1) * input.limit,
        take: input.limit,
      }),
      this.db.ticket.count({ where }),
    ]);
    return { items, total, page: input.page, limit: input.limit };
  }
  choices() {
    return this.db.membership.findMany({
      where: this.scope({}),
      select: memberSelect,
      orderBy: { user: { name: "asc" } },
    });
  }
  conversations() {
    return this.db.conversation.findMany({
      where: this.scope({ customerId: { not: null }, ticket: null }),
      select: { id: true, status: true },
      orderBy: { updatedAt: "desc" },
      take: 200,
    });
  }
  async find(id: string) {
    const ticket = await this.db.ticket.findFirst({
      where: this.scope({ id }),
      include: {
        assignee: { select: memberSelect },
        conversation: {
          select: {
            id: true,
            status: true,
            customer: { select: { name: true, email: true } },
          },
        },
      },
    });
    if (!ticket) throw new AppError(404, "Ticket not found.");
    return ticket;
  }
  async events(id: string, before?: string) {
    await this.find(id);
    const cursor = before
      ? await this.db.ticketEvent.findFirst({
          where: this.scope({ id: before, ticketId: id }),
          select: { id: true, createdAt: true },
        })
      : null;
    if (before && !cursor)
      throw new AppError(404, "Activity cursor not found.");
    const rows = await this.db.ticketEvent.findMany({
      where: this.scope({
        ticketId: id,
        ...(cursor
          ? {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            }
          : {}),
      }),
      select: {
        id: true,
        type: true,
        actorName: true,
        body: true,
        payload: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 51,
    });
    const page = rows.slice(0, 50);
    return {
      items: page.reverse(),
      before: rows.length > 50 ? (page[0]?.id ?? null) : null,
    };
  }
  async create(input: CreateTicketInput, actor: TicketActor) {
    return this.db.$transaction(async (tx) => {
      await this.lock(tx);
      const requestHash = hash(input);
      const previous = await tx.ticket.findFirst({
        where: this.scope({ requestId: input.requestId }),
      });
      if (previous) {
        if (previous.requestHash !== requestHash)
          throw new AppError(409, "This request identifier was already used.");
        return previous.id;
      }
      await this.member(tx, input.assigneeId);
      if (input.conversationId) {
        const conversation = await tx.conversation.findFirst({
          where: this.scope({
            id: input.conversationId,
            customerId: { not: null },
          }),
        });
        if (!conversation) throw new AppError(404, "Conversation not found.");
        if (
          await tx.ticket.findFirst({
            where: this.scope({ conversationId: conversation.id }),
          })
        )
          throw new AppError(409, "This conversation already has a ticket.");
      }
      const ticket = await tx.ticket.create({
        data: {
          organizationId: this.organizationId,
          conversationId: input.conversationId,
          assigneeId: input.assigneeId,
          subject: input.subject,
          priority: input.priority,
          origin: "MANUAL",
          requestId: input.requestId,
          requestHash,
        },
      });
      await recordTicketEvent(
        tx,
        this.organizationId,
        ticket.id,
        "CREATED",
        actor,
        {
          origin: "MANUAL",
          priority: ticket.priority,
          status: ticket.status,
          assigneeId: ticket.assigneeId,
          conversationId: ticket.conversationId,
        },
      );
      if (input.note)
        await recordTicketEvent(
          tx,
          this.organizationId,
          ticket.id,
          "NOTE_ADDED",
          actor,
          {},
          { body: input.note },
        );
      return ticket.id;
    });
  }
  async update(id: string, input: UpdateTicketInput, actor: TicketActor) {
    await this.db.$transaction(async (tx) => {
      await this.lock(tx);
      const ticket = await tx.ticket.findFirst({ where: this.scope({ id }) });
      if (!ticket) throw new AppError(404, "Ticket not found.");
      if (ticket.version !== input.version)
        throw new AppError(
          409,
          "This ticket changed. Reload it before saving your changes.",
        );
      if (input.assigneeId !== undefined)
        await this.member(tx, input.assigneeId);
      const { version: _version, ...fields } = input;
      void _version;
      const takeOver =
        (fields.status !== undefined && fields.status !== ticket.status) ||
        (fields.assigneeId !== undefined &&
          fields.assigneeId !== ticket.assigneeId);
      await applyTicketChanges(
        tx,
        ticket,
        { ...fields, ...(takeOver ? { managedByHandoff: false } : {}) },
        actor,
      );
    });
  }
  async note(
    id: string,
    input: { requestId: string; body: string },
    actor: TicketActor,
  ) {
    await this.db.$transaction(async (tx) => {
      await this.lock(tx);
      const ticket = await tx.ticket.findFirst({ where: this.scope({ id }) });
      if (!ticket) throw new AppError(404, "Ticket not found.");
      const previous = await tx.ticketEvent.findFirst({
        where: this.scope({ requestId: input.requestId }),
      });
      if (previous) {
        if (
          previous.type !== "NOTE_ADDED" ||
          previous.ticketId !== id ||
          previous.actorId !== actor.actorId ||
          previous.body !== input.body
        )
          throw new AppError(409, "This request identifier was already used.");
        return;
      }
      await recordTicketEvent(
        tx,
        this.organizationId,
        id,
        "NOTE_ADDED",
        actor,
        {},
        { ...input },
      );
      await tx.ticket.update({
        where: {
          id_organizationId: { id, organizationId: this.organizationId },
        },
        data: { version: { increment: 1 }, updatedAt: new Date() },
      });
    });
  }
  async contact(customerId: string, input: ContactTicketInput) {
    return this.db.$transaction(async (tx) => {
      await this.lock(tx);
      const requestHash = hash(input);
      const previous = await tx.ticketEvent.findFirst({
        where: this.scope({ requestId: input.requestId }),
        include: {
          ticket: {
            select: {
              conversationId: true,
              conversation: { select: { customerId: true } },
            },
          },
        },
      });
      if (previous) {
        if (
          previous.type !== "CONTACT_RECEIVED" ||
          previous.requestHash !== requestHash ||
          previous.ticket.conversation?.customerId !== customerId
        )
          throw new AppError(409, "This request identifier was already used.");
        return {
          ticketId: previous.ticketId,
          conversationId: previous.ticket.conversationId!,
        };
      }
      const customer = await tx.customer.findFirst({
        where: this.scope({ id: customerId }),
      });
      if (!customer) throw new AppError(401, "Customer session not found.");
      let conversationId = input.conversationId;
      if (conversationId) {
        const c = await tx.conversation.findFirst({
          where: this.scope({ id: conversationId, customerId }),
        });
        if (!c) throw new AppError(404, "Conversation not found.");
        if (c.status === "CLOSED")
          throw new AppError(
            409,
            "This conversation is closed. Start a new chat before requesting a follow-up.",
          );
      } else {
        conversationId = (
          await tx.conversation.create({
            data: { organizationId: this.organizationId, customerId },
          })
        ).id;
      }
      await tx.customer.update({
        where: {
          id_organizationId: {
            id: customerId,
            organizationId: this.organizationId,
          },
        },
        data: { name: input.name, email: input.email },
      });
      let ticket = await tx.ticket.findFirst({
        where: this.scope({ conversationId }),
      });
      if (!ticket) {
        ticket = await tx.ticket.create({
          data: {
            organizationId: this.organizationId,
            conversationId,
            subject: "Customer requested a follow-up",
            origin: "CONTACT",
            managedByHandoff: false,
          },
        });
        await recordTicketEvent(
          tx,
          this.organizationId,
          ticket.id,
          "CREATED",
          { actorId: null, actorName: "Customer" },
          { origin: "CONTACT", status: "OPEN", priority: "NORMAL" },
        );
      } else {
        ticket = await applyTicketChanges(
          tx,
          ticket,
          {
            managedByHandoff: false,
            ...(["RESOLVED", "CLOSED"].includes(ticket.status)
              ? { status: "OPEN" as const }
              : {}),
          },
          { actorId: null, actorName: "Customer" },
        );
      }
      await recordTicketEvent(
        tx,
        this.organizationId,
        ticket.id,
        "CONTACT_RECEIVED",
        { actorId: null, actorName: "Customer" },
        { fields: ["name", "email"] },
        {
          body: input.message || undefined,
          requestId: input.requestId,
          requestHash,
        },
      );
      await tx.ticket.update({
        where: {
          id_organizationId: {
            id: ticket.id,
            organizationId: this.organizationId,
          },
        },
        data: { updatedAt: new Date(), version: { increment: 1 } },
      });
      await tx.realtimeEvent.create({
        data: { organizationId: this.organizationId, conversationId },
      });
      return { ticketId: ticket.id, conversationId };
    });
  }
}
