import { z } from "zod";
import { emailSchema, nameSchema } from "@/schemas/auth";
export const ticketStatusSchema = z.enum([
  "OPEN",
  "PENDING",
  "RESOLVED",
  "CLOSED",
]);
export const ticketPrioritySchema = z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]);
const id = z.string().min(1).max(100);
const subject = z.string().trim().min(3).max(160);
export const ticketListSchema = z
  .object({
    q: z.string().trim().max(200).default(""),
    status: ticketStatusSchema.optional(),
    priority: ticketPrioritySchema.optional(),
    assignee: z.string().min(1).max(100).optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
export const createTicketSchema = z
  .object({
    requestId: z.uuid(),
    subject,
    priority: ticketPrioritySchema.default("NORMAL"),
    assigneeId: id.nullable().default(null),
    conversationId: id.optional(),
    note: z.string().trim().max(5000).default(""),
  })
  .strict();
export const updateTicketSchema = z
  .object({
    version: z.number().int().positive(),
    subject: subject.optional(),
    status: ticketStatusSchema.optional(),
    priority: ticketPrioritySchema.optional(),
    assigneeId: id.nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 1, "Choose a ticket field to update.");
export const ticketNoteSchema = z
  .object({ requestId: z.uuid(), body: z.string().trim().min(1).max(5000) })
  .strict();
export const ticketEventsSchema = z.object({ before: id.optional() }).strict();
export const contactTicketSchema = z
  .object({
    requestId: z.uuid(),
    conversationId: id.optional(),
    name: nameSchema,
    email: emailSchema,
    message: z.string().trim().max(2000).default(""),
  })
  .strict();
export type TicketListInput = z.infer<typeof ticketListSchema>;
export type CreateTicketInput = z.infer<typeof createTicketSchema>;
export type UpdateTicketInput = z.infer<typeof updateTicketSchema>;
export type ContactTicketInput = z.infer<typeof contactTicketSchema>;
