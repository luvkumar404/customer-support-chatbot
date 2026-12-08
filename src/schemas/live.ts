import { z } from "zod";
export const conversationIdSchema = z.string().min(1).max(100);
export const conversationInput = z
  .object({ conversationId: conversationIdSchema })
  .strict();
export const handoffInput = z
  .object({ conversationId: conversationIdSchema.optional() })
  .strict();
export const messageInput = z
  .object({
    conversationId: conversationIdSchema,
    clientMessageId: z.uuid(),
    content: z.string().trim().min(1).max(2000),
  })
  .strict();
export const availabilityInput = z
  .object({
    status: z.enum(["ONLINE", "OFFLINE"]),
    maxConcurrent: z.number().int().min(1).max(20),
  })
  .strict();
export const transitionInput = z
  .object({
    conversationId: conversationIdSchema,
    action: z.enum(["return_ai", "close"]),
  })
  .strict();
export const typingInput = z
  .object({ conversationId: conversationIdSchema, active: z.boolean() })
  .strict();
export const customerSocketClaims = z
  .object({
    audience: z.literal("relay-live-customer-v1"),
    key: z.uuid(),
    origin: z.string().max(300),
    customerId: conversationIdSchema,
    organizationId: conversationIdSchema,
    expiresAt: z.number().int(),
  })
  .strict();
