import { describe, expect, it } from "vitest";
import {
  ticketListSchema,
  createTicketSchema,
  updateTicketSchema,
  ticketNoteSchema,
  contactTicketSchema,
} from "@/schemas/tickets";
const requestId = "406133ea-37e6-4c06-952f-6f39988d6880";
describe("ticket input boundaries", () => {
  it("requires bounded pagination and recognized statuses and priorities", () => {
    expect(ticketListSchema.parse({})).toMatchObject({ page: 1, limit: 25 });
    for (const input of [
      { page: -1 },
      { limit: 1000 },
      { status: "INVALID" },
      { priority: "EXTREME" },
      { organizationId: "foreign" },
    ])
      expect(ticketListSchema.safeParse(input).success).toBe(false);
  });
  it("requires a version and at least one editable field", () => {
    expect(updateTicketSchema.safeParse({ version: 1 }).success).toBe(false);
    expect(updateTicketSchema.safeParse({ status: "RESOLVED" }).success).toBe(
      false,
    );
    expect(
      updateTicketSchema.safeParse({ version: 1, conversationId: "move" })
        .success,
    ).toBe(false);
    expect(
      updateTicketSchema.parse({ version: 1, assigneeId: null }).assigneeId,
    ).toBeNull();
  });
  it("rejects injected tenant/actor metadata and oversized notes", () => {
    expect(
      createTicketSchema.safeParse({
        requestId,
        subject: "A ticket",
        actorId: "forged",
      }).success,
    ).toBe(false);
    expect(
      ticketNoteSchema.safeParse({ requestId, body: "x".repeat(5001) }).success,
    ).toBe(false);
    expect(ticketNoteSchema.safeParse({ requestId, body: "  " }).success).toBe(
      false,
    );
  });
  it("normalizes contact details and rejects unsafe emails or customer overrides", () => {
    expect(
      contactTicketSchema.parse({
        requestId,
        name: " Alex ",
        email: " ALEX@Example.com ",
      }),
    ).toMatchObject({ name: "Alex", email: "alex@example.com" });
    expect(
      contactTicketSchema.safeParse({
        requestId,
        name: "Alex",
        email: "person@example.com\r\nBcc:attacker@example.com",
      }).success,
    ).toBe(false);
    expect(
      contactTicketSchema.safeParse({
        requestId,
        name: "Alex",
        email: "alex@example.com",
        customerId: "other",
      }).success,
    ).toBe(false);
  });
});
