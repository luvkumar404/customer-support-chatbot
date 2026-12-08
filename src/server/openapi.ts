import { z } from "zod";
import * as auth from "@/schemas/auth";
import * as chat from "@/schemas/chat";
import * as knowledge from "@/schemas/knowledge";
import * as live from "@/schemas/live";
import * as widget from "@/schemas/widget";
import * as tickets from "@/schemas/tickets";
import * as analytics from "@/schemas/analytics";

type Endpoint = {
  path: string;
  method: string;
  summary: string;
  body?: z.ZodType;
  query?: z.ZodType;
  public?: boolean;
  stream?: boolean;
  status?: number;
};
export const endpoints: Endpoint[] = [
  {
    path: "/health",
    method: "get",
    summary: "Dependency health (503 when degraded)",
    public: true,
  },
  {
    path: "/auth/{path}",
    method: "get",
    summary: "Auth.js session, CSRF, providers and sign-in pages",
    public: true,
  },
  {
    path: "/auth/{path}",
    method: "post",
    summary:
      "Auth.js credential callback and sign-out; form encoded with CSRF token",
    public: true,
  },
  {
    path: "/auth/register",
    method: "post",
    summary: "Register a workspace owner",
    body: auth.registerSchema,
    public: true,
    status: 201,
  },
  {
    path: "/organizations/current",
    method: "get",
    summary: "Read current workspace",
  },
  {
    path: "/organizations/current",
    method: "patch",
    summary: "Rename workspace (owner/admin)",
    body: auth.settingsSchema,
  },
  {
    path: "/organizations/switch",
    method: "post",
    summary: "Switch session workspace",
    body: auth.switchOrganizationSchema,
  },
  { path: "/agents", method: "get", summary: "List members (owner/admin)" },
  {
    path: "/agents/{membershipId}",
    method: "patch",
    summary: "Change member role (owner)",
    body: auth.roleSchema,
  },
  {
    path: "/agents/{membershipId}",
    method: "delete",
    summary: "Remove member (owner/admin)",
  },
  {
    path: "/invitations",
    method: "get",
    summary: "List invitations (owner/admin)",
  },
  {
    path: "/invitations",
    method: "post",
    summary: "Invite an agent (owner/admin)",
    body: auth.invitationSchema,
    status: 201,
  },
  {
    path: "/invitations/{invitationId}",
    method: "delete",
    summary: "Revoke invitation",
  },
  {
    path: "/invitations/accept",
    method: "post",
    summary: "Accept invitation, registering when signed out",
    body: z.union([auth.acceptInvitationSchema, auth.invitedRegisterSchema]),
    status: 201,
    public: true,
  },
  {
    path: "/knowledge-base",
    method: "get",
    summary: "List knowledge (owner/admin)",
  },
  {
    path: "/knowledge-base",
    method: "post",
    summary: "Create pasted knowledge",
    body: knowledge.textSourceSchema,
    status: 201,
  },
  {
    path: "/knowledge-base/uploads",
    method: "post",
    summary: "Create presigned upload",
    body: knowledge.uploadSchema,
    status: 201,
  },
  {
    path: "/knowledge-base/{sourceId}/complete",
    method: "post",
    summary: "Complete upload and enqueue ingestion",
    status: 202,
  },
  {
    path: "/knowledge-base/{sourceId}/reprocess",
    method: "post",
    summary: "Reprocess knowledge",
    status: 202,
  },
  {
    path: "/knowledge-base/{sourceId}",
    method: "delete",
    summary: "Delete knowledge",
    status: 202,
  },
  {
    path: "/chat",
    method: "get",
    summary:
      "Read admin test-chat history, or list chats without conversationId",
    query: live.conversationInput.partial(),
  },
  {
    path: "/chat",
    method: "post",
    summary: "Stream admin test-chat answer",
    body: chat.chatSchema,
    stream: true,
  },
  {
    path: "/chat/settings",
    method: "get",
    summary: "Read provider fallback order",
  },
  {
    path: "/chat/settings",
    method: "patch",
    summary: "Set provider fallback order",
    body: chat.chatSettingsSchema,
  },
  {
    path: "/widget/settings",
    method: "get",
    summary: "Read widget configuration (owner/admin)",
  },
  {
    path: "/widget/settings",
    method: "patch",
    summary: "Update widget configuration",
    body: widget.widgetSettingsSchema,
  },
  {
    path: "/widget/session",
    method: "post",
    summary: "Start or resume an allowlisted website session",
    body: widget.widgetSessionSchema,
    public: true,
  },
  {
    path: "/widget/chat",
    method: "post",
    summary: "Stream a customer AI answer",
    body: chat.chatSchema,
    stream: true,
  },
  {
    path: "/widget/history",
    method: "post",
    summary: "Read owned conversation history",
    body: live.conversationInput,
  },
  {
    path: "/widget/handoff",
    method: "post",
    summary: "Request a human agent",
    body: live.handoffInput,
  },
  {
    path: "/widget/messages",
    method: "post",
    summary: "Send a message to human support",
    body: live.messageInput,
  },
  {
    path: "/widget/realtime",
    method: "post",
    summary: "Issue short-lived Socket.IO credential",
  },
  {
    path: "/widget/contact",
    method: "post",
    summary: "Leave contact details for a ticket",
    body: tickets.contactTicketSchema,
  },
  {
    path: "/widget/close",
    method: "post",
    summary: "Close an answered AI conversation",
    body: analytics.closeConversationSchema,
  },
  {
    path: "/widget/csat",
    method: "post",
    summary:
      "Rate own closed conversation once (1–5); omit score to read the existing rating",
    body: z.union([analytics.csatSchema, analytics.closeConversationSchema]),
  },
  {
    path: "/conversations",
    method: "get",
    summary: "List customer conversations",
  },
  {
    path: "/conversations/{conversationId}",
    method: "get",
    summary: "Read conversation snapshot",
  },
  {
    path: "/conversations/{conversationId}",
    method: "patch",
    summary: "Close or return assigned conversation to AI",
    body: live.transitionInput.omit({ conversationId: true }),
  },
  {
    path: "/tickets",
    method: "get",
    summary: "Search and filter tickets",
    query: tickets.ticketListSchema,
  },
  {
    path: "/tickets",
    method: "post",
    summary: "Create ticket",
    body: tickets.createTicketSchema,
    status: 201,
  },
  { path: "/tickets/{ticketId}", method: "get", summary: "Read ticket" },
  {
    path: "/tickets/{ticketId}",
    method: "patch",
    summary: "Update ticket using optimistic version",
    body: tickets.updateTicketSchema,
  },
  {
    path: "/tickets/{ticketId}/notes",
    method: "post",
    summary: "Add internal ticket note",
    body: tickets.ticketNoteSchema,
    status: 201,
  },
  {
    path: "/tickets/{ticketId}/events",
    method: "get",
    summary: "Read ticket event history",
    query: tickets.ticketEventsSchema,
  },
  {
    path: "/analytics",
    method: "get",
    summary:
      "Read worker-computed analytics (owner/admin); dates default to last 30 days, inclusive UTC, maximum 366 days",
    query: analytics.analyticsRangeSchema,
  },
  { path: "/docs", method: "get", summary: "Swagger UI", public: true },
  {
    path: "/docs/openapi.json",
    method: "get",
    summary: "OpenAPI 3.1 document",
    public: true,
  },
  {
    path: "/docs/init.js",
    method: "get",
    summary: "Swagger UI initializer",
    public: true,
  },
  {
    path: "/docs/assets/{asset}",
    method: "get",
    summary: "Local Swagger bundle or stylesheet",
    public: true,
  },
];
const jsonSchema = (schema: z.ZodType) =>
  z.toJSONSchema(schema, { io: "input", target: "draft-2020-12" });
export function openApiDocument() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of endpoints) {
    const parameters: unknown[] = [...e.path.matchAll(/\{([^}]+)\}/g)].map(
      (m) => ({
        name: m[1],
        in: "path",
        required: true,
        schema: { type: "string" },
      }),
    );
    if (e.query) {
      const schema = jsonSchema(e.query);
      for (const [name, property] of Object.entries(schema.properties ?? {}))
        parameters.push({
          name,
          in: "query",
          required:
            e.path === "/analytics"
              ? false
              : (schema.required?.includes(name) ?? false),
          schema: property,
        });
    }
    const customer =
      e.path.startsWith("/widget/") &&
      e.path !== "/widget/settings" &&
      !e.public;
    if (!["get", "head"].includes(e.method) || customer)
      parameters.push({
        name: "Origin",
        in: "header",
        required: true,
        schema: { type: "string" },
        description:
          "Application origin; widget calls originate inside the support iframe.",
      });
    const responses: Record<string, unknown> = {
      [e.status ?? 200]: {
        description: e.stream
          ? "SSE events: meta, delta, done, error; errors after streaming begins are events."
          : "Success",
        ...(e.stream
          ? { content: { "text/event-stream": { schema: { type: "string" } } } }
          : {}),
      },
    };
    for (const [code, description] of Object.entries({
      400: "Invalid input",
      401: "Authentication required",
      403: "Forbidden or origin rejected",
      404: "Resource not found",
      409: "State conflict or version mismatch",
      413: "Body too large",
      429: "Rate limit exceeded",
      500: "Unexpected error",
      503: "Dependency unavailable",
    }))
      responses[code] = {
        description,
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/Error" },
          },
        },
        ...(code === "429"
          ? {
              headers: {
                "Retry-After": {
                  schema: { type: "integer" },
                  description: "Seconds to wait",
                },
              },
            }
          : {}),
      };
    const operation = {
      summary: e.summary,
      tags: [e.path.split("/")[1]],
      security: e.public
        ? []
        : customer
          ? [{ WidgetBearer: [] }]
          : [{ SessionCookie: [] }],
      parameters,
      responses,
      ...(e.body
        ? {
            requestBody: {
              required: true,
              content: { "application/json": { schema: jsonSchema(e.body) } },
            },
          }
        : {}),
    };
    (paths[`/api${e.path}`] ??= {})[e.method] = operation;
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Customer Support API",
      version: "0.7.0",
      description:
        "Tenant scope comes from the live authenticated session. Dashboard access uses Auth.js cookies; sign in through the application first. Public widget operations use scoped bearer tokens issued by /api/widget/session. Zod refinements (including UTF-8 password limits and cross-field validation) are enforced at runtime. Auth.js owns /api/auth/{path} protocol endpoints; use its CSRF and form flow. Socket.IO commands are a separate protocol. Error responses carry requestId and X-Request-Id; application APIs are no-store.",
    },
    servers: [{ url: "/" }],
    paths,
    components: {
      securitySchemes: {
        SessionCookie: {
          type: "apiKey",
          in: "cookie",
          name: "authjs.session-token",
          description:
            "HTTPS uses __Secure-authjs.session-token. Sign in through the app.",
        },
        WidgetBearer: { type: "http", scheme: "bearer" },
      },
      schemas: {
        Error: jsonSchema(
          z.object({ error: z.string(), requestId: z.string() }),
        ),
      },
    },
  };
}
