import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { getPrisma } from "@/lib/prisma";
import { TicketRepository } from "@/server/repositories/ticket.repository";
import { LiveRepository } from "@/server/repositories/live.repository";
import {
  createWidgetSession,
  authenticateWidget,
  widgetHistory,
} from "@/server/services/widget.service";
import { defaultWidgetSettings } from "@/schemas/widget";
import {
  createTicket,
  updateTicket,
  addTicketNote,
  listTickets,
  getTicket,
  getTicketEvents,
  requestTicketFollowUp,
} from "@/server/services/ticket.service";
import type { Actor } from "@/types/auth";
const users: string[] = [];
const orgs: string[] = [];
let a: Actor;
let b: Actor;
let teammate: Actor;
async function account(orgId?: string): Promise<Actor> {
  const user = await getPrisma().user.create({
    data: {
      email: `${randomUUID()}@example.test`,
      name: `Agent ${users.length + 1}`,
      passwordHash: "not-a-login-hash",
    },
  });
  users.push(user.id);
  if (!orgId) {
    const org = await getPrisma().organization.create({
      data: {
        name: "Ticket test",
        slug: randomUUID(),
        settings: {
          widget: {
            ...defaultWidgetSettings,
            enabled: true,
            allowedOrigins: ["https://customer.example"],
          },
        },
      },
    });
    orgId = org.id;
    orgs.push(orgId);
  }
  const member = await getPrisma().membership.create({
    data: { userId: user.id, organizationId: orgId, role: "AGENT" },
  });
  return {
    userId: user.id,
    organizationId: orgId,
    membershipId: member.id,
    role: "AGENT",
  };
}
async function customer(actor: Actor) {
  const org = await getPrisma().organization.findUniqueOrThrow({
    where: { id: actor.organizationId },
  });
  const session = await createWidgetSession({
    key: org.widgetKey,
    parentOrigin: "https://customer.example",
  });
  const claims = await authenticateWidget(session.token);
  return { ...session, claims };
}
beforeAll(async () => {
  a = await account();
  b = await account();
  teammate = await account(a.organizationId);
});
afterAll(async () => {
  await getPrisma().organization.deleteMany({ where: { id: { in: orgs } } });
  await getPrisma().user.deleteMany({ where: { id: { in: users } } });
  await getPrisma().$disconnect();
});
describe("tenant-isolated tickets, automation, and audit history", () => {
  it("creates offline tickets exactly once and preserves a manually resolved ticket during reconciliation", async () => {
    const c = await customer(a);
    const live = new LiveRepository(a.organizationId);
    const id = await live.handoff(c.claims.customerId);
    const ticket = await getPrisma().ticket.findFirstOrThrow({
      where: { organizationId: a.organizationId, conversationId: id },
    });
    await live.reconcile();
    await live.reconcile();
    let detail = await getTicket(a, ticket.id);
    expect(detail.version).toBe(1);
    expect(
      detail.activity.items.filter((e) => e.type === "CREATED"),
    ).toHaveLength(1);
    detail = await updateTicket(a, ticket.id, {
      version: detail.version,
      status: "RESOLVED",
      priority: "URGENT",
      assigneeId: teammate.membershipId,
    });
    expect(detail.managedByHandoff).toBe(false);
    await live.reconcile();
    expect(await getTicket(a, ticket.id)).toMatchObject({
      status: "RESOLVED",
      assigneeId: teammate.membershipId,
      priority: "URGENT",
    });
    expect(detail.activity.items.map((e) => e.type)).toEqual(
      expect.arrayContaining([
        "STATUS_CHANGED",
        "ASSIGNEE_CHANGED",
        "PRIORITY_CHANGED",
      ]),
    );
  });
  it("audits automatic assignment and close while preserving manual ownership", async () => {
    const isolated = await account();
    const c = await customer(isolated);
    const live = new LiveRepository(isolated.organizationId);
    const id = await live.handoff(c.claims.customerId);
    const ticket = await getPrisma().ticket.findFirstOrThrow({
      where: { organizationId: isolated.organizationId, conversationId: id },
    });
    await live.connection(
      isolated.membershipId,
      randomUUID(),
      "ticket-fixture",
    );
    await live.availability(isolated.membershipId, "ONLINE", 1);
    const assigned = await getTicket(isolated, ticket.id);
    expect(assigned).toMatchObject({
      status: "PENDING",
      assigneeId: isolated.membershipId,
    });
    await live.transition(isolated.membershipId, false, id, "close");
    const closed = await getTicket(isolated, ticket.id);
    expect(closed.status).toBe("RESOLVED");
    expect(
      closed.activity.items.filter((e) => e.type === "STATUS_CHANGED"),
    ).toHaveLength(2);
  });
  it("supports manual tickets, idempotent creation/notes, and stale-edit conflicts", async () => {
    const input = {
      requestId: randomUUID(),
      subject: "Manual refund investigation",
      note: "Initial private context",
    };
    const ticket = await createTicket(a, input);
    expect((await createTicket(a, input)).id).toBe(ticket.id);
    const results = await Promise.allSettled([
      updateTicket(a, ticket.id, {
        version: ticket.version,
        subject: "First edit wins",
      }),
      updateTicket(teammate, ticket.id, {
        version: ticket.version,
        priority: "HIGH",
      }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    const note = {
      requestId: randomUUID(),
      body: "Only one copy of this internal note",
    };
    await Promise.all([
      addTicketNote(a, ticket.id, note),
      addTicketNote(a, ticket.id, note),
    ]);
    expect(
      (await getTicket(a, ticket.id)).activity.items.filter(
        (e) => e.body === note.body,
      ),
    ).toHaveLength(1);
    await expect(
      addTicketNote(teammate, ticket.id, note),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      createTicket(a, { ...input, subject: "Different payload" }),
    ).rejects.toMatchObject({ status: 409 });
  });
  it("denies foreign tickets, notes, conversations, assignees, cursors, and removed memberships", async () => {
    const ticket = await createTicket(a, {
      requestId: randomUUID(),
      subject: "Private tenant ticket",
    });
    const foreign = await createTicket(b, {
      requestId: randomUUID(),
      subject: "Foreign ticket",
    });
    await expect(getTicket(b, ticket.id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      updateTicket(b, ticket.id, { version: ticket.version, status: "CLOSED" }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      addTicketNote(b, ticket.id, { requestId: randomUUID(), body: "Denied" }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      updateTicket(a, ticket.id, {
        version: ticket.version,
        assigneeId: b.membershipId,
      }),
    ).rejects.toMatchObject({ status: 404 });
    const c = await customer(b);
    const id = await new LiveRepository(b.organizationId).handoff(
      c.claims.customerId,
    );
    await expect(
      createTicket(a, {
        requestId: randomUUID(),
        subject: "Forged conversation",
        conversationId: id,
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      getTicketEvents(a, ticket.id, foreign.activity.items[0].id),
    ).rejects.toMatchObject({ status: 404 });
    const removed = await account(a.organizationId);
    await getPrisma().membership.delete({
      where: { id: removed.membershipId },
    });
    await expect(listTickets(removed, {})).rejects.toMatchObject({
      status: 401,
    });
  });
  it("captures contact details privately, reuses the conversation's ticket, and reopens a new follow-up explicitly", async () => {
    const c = await customer(a);
    const id = await new LiveRepository(a.organizationId).handoff(
      c.claims.customerId,
    );
    const request = {
      requestId: randomUUID(),
      conversationId: id,
      name: "Customer Person",
      email: "Person@Example.Test",
      message: "Please follow up about my return.",
    };
    const result = await requestTicketFollowUp(c.token, request);
    expect(await requestTicketFollowUp(c.token, request)).toEqual(result);
    let ticket = await getTicket(a, result.ticketId);
    expect(ticket.contact).toEqual({
      name: "Customer Person",
      email: "person@example.test",
    });
    expect(ticket.managedByHandoff).toBe(false);
    const secret = "PRIVATE INTERNAL CUSTOMER STRATEGY";
    await addTicketNote(a, ticket.id, {
      requestId: randomUUID(),
      body: secret,
    });
    expect(JSON.stringify(await widgetHistory(c.token, id))).not.toContain(
      secret,
    );
    expect(Object.keys(result).sort()).toEqual(["conversationId", "ticketId"]);
    ticket = await getTicket(a, ticket.id);
    await updateTicket(a, ticket.id, {
      version: ticket.version,
      status: "CLOSED",
    });
    await requestTicketFollowUp(c.token, {
      ...request,
      requestId: randomUUID(),
      message: "A new follow-up request",
    });
    expect((await getTicket(a, ticket.id)).status).toBe("OPEN");
    const other = await customer(a);
    await expect(
      requestTicketFollowUp(other.token, request),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      requestTicketFollowUp(other.token, {
        ...request,
        requestId: randomUUID(),
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      requestTicketFollowUp(c.token, {
        ...request,
        email: "changed@example.test",
      }),
    ).rejects.toMatchObject({ status: 409 });
    const fresh = await requestTicketFollowUp(c.token, {
      requestId: randomUUID(),
      name: "Customer Person",
      email: "person@example.test",
      message: "A separate request",
    });
    expect(fresh.conversationId).not.toBe(id);
    expect((await getTicket(a, fresh.ticketId)).origin).toBe("CONTACT");
  });
  it("searches and filters with pagination without leaking request metadata", async () => {
    const marker = `Search-${randomUUID()}`;
    for (let i = 0; i < 3; i++)
      await createTicket(a, {
        requestId: randomUUID(),
        subject: `${marker} ${i}`,
        priority: "HIGH",
        assigneeId: a.membershipId,
      });
    const first = await listTickets(a, {
      q: marker,
      priority: "HIGH",
      status: "OPEN",
      assignee: "me",
      limit: 2,
    });
    const next = await listTickets(a, { q: marker, limit: 2, page: 2 });
    expect(first.total).toBe(3);
    expect(first.items).toHaveLength(2);
    expect(next.items).toHaveLength(1);
    expect(new Set([...first.items, ...next.items].map((t) => t.id)).size).toBe(
      3,
    );
    expect(JSON.stringify(first)).not.toContain("requestHash");
    expect((await listTickets(b, { q: marker })).total).toBe(0);
    await addTicketNote(a, first.items[0].id, {
      requestId: randomUUID(),
      body: `Find this ${marker}-note`,
    });
    expect((await listTickets(a, { q: `${marker}-note` })).total).toBe(1);
  });
  it("audits unassignment and preserves author names when a membership is deleted", async () => {
    const member = await account(a.organizationId);
    const ticket = await createTicket(a, {
      requestId: randomUUID(),
      subject: "Membership deletion audit",
      assigneeId: member.membershipId,
    });
    await addTicketNote(member, ticket.id, {
      requestId: randomUUID(),
      body: "Authored before removal",
    });
    const prior = await getTicket(a, ticket.id);
    await getPrisma().membership.delete({ where: { id: member.membershipId } });
    const after = await getTicket(a, ticket.id);
    expect(after.assigneeId).toBeNull();
    expect(after.version).toBeGreaterThan(prior.version);
    expect(
      after.activity.items.find((e) => e.body === "Authored before removal")
        ?.actorName,
    ).toMatch(/^Agent /);
    expect(
      after.activity.items.some(
        (e) =>
          e.type === "ASSIGNEE_CHANGED" &&
          JSON.stringify(e.payload).includes("membership_removed"),
      ),
    ).toBe(true);
  });
  it("paginates an immutable audit trail without missing or repeating events", async () => {
    const ticket = await createTicket(a, {
      requestId: randomUUID(),
      subject: "Long activity history",
    });
    const now = Date.now();
    await getPrisma().ticketEvent.createMany({
      data: Array.from({ length: 55 }, (_, i) => ({
        id: randomUUID(),
        organizationId: a.organizationId,
        ticketId: ticket.id,
        type: "NOTE_ADDED" as const,
        actorName: "System",
        body: `Fixture note ${i}`,
        createdAt: new Date(now + i),
      })),
    });
    const repo = new TicketRepository(a.organizationId);
    const first = await repo.events(ticket.id);
    expect(first.items).toHaveLength(50);
    expect(first.before).toBeTruthy();
    const older = await repo.events(ticket.id, first.before!);
    expect(older.items).toHaveLength(6);
    expect(older.before).toBeNull();
    expect(
      new Set([...first.items, ...older.items].map((e) => e.id)).size,
    ).toBe(56);
  });
});
