import type { Actor } from "@/types/auth";
export type LivePrincipal =
  | { kind: "agent"; actor: Actor; expiresAt: number }
  | {
      kind: "customer";
      organizationId: string;
      customerId: string;
      key: string;
      origin: string;
      expiresAt: number;
    };
export type LiveStatus = "AI" | "WAITING_HUMAN" | "HUMAN" | "CLOSED";
export type ConversationSummary = {
  id: string;
  status: LiveStatus;
  assignedAgentId: string | null;
  handoffAt: string | null;
  updatedAt: string;
  ticketId: string | null;
};
export type LiveMessage = {
  id: string;
  role: string;
  content: string;
  sources: { number: number; title: string }[];
};
export type LiveSnapshot = {
  conversation: ConversationSummary;
  messages: LiveMessage[];
};
export type Ack<T = unknown> =
  { ok: true; data: T } | { ok: false; error: string; status?: number };
