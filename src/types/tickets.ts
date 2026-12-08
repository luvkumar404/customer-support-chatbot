import type { LiveSnapshot } from "@/types/live";
export type TicketStatus = "OPEN" | "PENDING" | "RESOLVED" | "CLOSED";
export type TicketPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";
export type TicketSummary = {
  id: string;
  subject: string;
  status: TicketStatus;
  priority: TicketPriority;
  assigneeId: string | null;
  assignee: { id: string; name: string } | null;
  conversationId: string | null;
  version: number;
  origin: string;
  managedByHandoff: boolean;
  createdAt: string;
  updatedAt: string;
};
export type TicketActivity = {
  id: string;
  type: string;
  actorName: string;
  body: string | null;
  payload: unknown;
  createdAt: string;
};
export type ActivityPage = { items: TicketActivity[]; before: string | null };
export type TicketDetail = TicketSummary & {
  activity: ActivityPage;
  thread: LiveSnapshot | null;
  contact: { name: string | null; email: string | null } | null;
};
export type TicketList = {
  items: TicketSummary[];
  total: number;
  page: number;
  limit: number;
};
export type TicketChoices = {
  members: { id: string; name: string }[];
  conversations: { id: string; status: string }[];
};
