import { authorize } from "@/lib/authorization";
import { AppError } from "@/lib/errors";
import { signWidgetToken, verifyWidgetToken } from "@/lib/widget-token";
import {
  widgetSettingsSchema,
  defaultWidgetSettings,
  widgetKeySchema,
  originSchema,
  widgetSessionSchema,
} from "@/schemas/widget";
import {
  WidgetRepository,
  widgetDirectory,
} from "@/server/repositories/widget.repository";
import { ChatRepository } from "@/server/repositories/chat.repository";
import { prepareConversation } from "@/server/services/chat.service";
import type { Actor } from "@/types/auth";
import type { Prisma } from "@/generated/prisma/client";
import { LiveRepository } from "@/server/repositories/live.repository";
import { IngestionError } from "@/server/rag/errors";
import { chatSchema } from "@/schemas/chat";

function settingsFromJson(settings: Prisma.JsonValue) {
  const result = widgetSettingsSchema.safeParse(
    settings && typeof settings === "object" && !Array.isArray(settings)
      ? settings.widget
      : undefined,
  );
  return result.success ? result.data : defaultWidgetSettings;
}
export async function getWidgetSettings(actor: Actor) {
  authorize(actor, "organization:update", {
    organizationId: actor.organizationId,
  });
  const org = await new WidgetRepository(actor.organizationId).organization();
  if (!org) throw new AppError(404, "Organization not found.");
  return { key: org.widgetKey, settings: settingsFromJson(org.settings) };
}
export async function saveWidgetSettings(actor: Actor, input: unknown) {
  authorize(actor, "organization:update", {
    organizationId: actor.organizationId,
  });
  const settings = widgetSettingsSchema.parse(input);
  await new WidgetRepository(actor.organizationId).save(settings);
  return getWidgetSettings(actor);
}
export async function publicWidget(key: string, parentOrigin: string) {
  const validKey = widgetKeySchema.safeParse(key);
  const origin = originSchema.safeParse(parentOrigin);
  if (!validKey.success || !origin.success)
    throw new AppError(
      403,
      "This support widget is unavailable on this website.",
    );
  const org = await widgetDirectory.byKey(key);
  if (!org)
    throw new AppError(
      403,
      "This support widget is unavailable on this website.",
    );
  const settings = settingsFromJson(org.settings);
  if (!settings.enabled || !settings.allowedOrigins.includes(parentOrigin))
    throw new AppError(
      403,
      "This support widget is unavailable on this website.",
    );
  return { organizationId: org.id, key: org.widgetKey, settings };
}
export async function createWidgetSession(input: unknown) {
  const { key, parentOrigin, token } = widgetSessionSchema.parse(input);
  const widget = await publicWidget(key, parentOrigin);
  const repo = new WidgetRepository(widget.organizationId);
  let customer;
  if (token) {
    // Never convert a forged/foreign token into a valid session. The client may
    // explicitly start over after a 401, without carrying its old conversation.
    const claims = verifyWidgetToken(token);
    if (
      claims.key !== key ||
      claims.organizationId !== widget.organizationId ||
      claims.origin !== parentOrigin
    )
      throw new AppError(401, "Invalid support session.");
    customer = await repo.customer(claims.customerId, parentOrigin);
    if (!customer)
      throw new AppError(401, "Your support session is no longer available.");
  } else {
    customer = await repo.createCustomer(parentOrigin);
  }
  return {
    token: signWidgetToken({
      customerId: customer.id,
      organizationId: widget.organizationId,
      key,
      origin: parentOrigin,
    }),
    appearance: {
      title: widget.settings.title,
      welcomeMessage: widget.settings.welcomeMessage,
      brandColor: widget.settings.brandColor,
      position: widget.settings.position,
    },
  };
}
export async function authenticateWidget(token: string) {
  const claims = verifyWidgetToken(token);
  const widget = await publicWidget(claims.key, claims.origin);
  if (
    widget.organizationId !== claims.organizationId ||
    !(await new WidgetRepository(claims.organizationId).customer(
      claims.customerId,
      claims.origin,
    ))
  )
    throw new AppError(401, "Invalid support session.");
  return claims;
}
export async function prepareWidgetChat(
  token: string,
  input: unknown,
  signal: AbortSignal,
) {
  const claims = await authenticateWidget(token);
  const parsed = chatSchema.parse(input);
  let events;
  try {
    events = await prepareConversation(
      new ChatRepository(claims.organizationId),
      { customerId: claims.customerId },
      parsed,
      signal,
    );
  } catch (error) {
    if (
      !signal.aborted &&
      error instanceof IngestionError &&
      parsed.conversationId
    )
      await new LiveRepository(claims.organizationId)
        .failure(claims.customerId, parsed.conversationId)
        .catch(() => {});
    throw error;
  }
  // The public surface exposes cited titles, not entire private reference passages.
  return (async function* () {
    let id: string | undefined;
    try {
      for await (const event of events) {
        if (event.type === "meta") id = event.conversationId;
        if (event.type === "done" && event.handoffSuggested && id)
          await new LiveRepository(claims.organizationId)
            .handoff(claims.customerId, id, "low_confidence")
            .catch(() => {});
        if (event.type === "error" && id)
          await new LiveRepository(claims.organizationId)
            .failure(claims.customerId, id)
            .catch(() => {});
        yield "sources" in event
          ? {
              ...event,
              sources:
                event.type === "meta"
                  ? []
                  : event.sources.map((s) => ({ ...s, content: "" })),
            }
          : event;
      }
    } finally {
      await events.return(undefined);
    }
  })();
}
export async function widgetHistory(token: string, conversationId: string) {
  const claims = await authenticateWidget(token);
  const history = await new ChatRepository(claims.organizationId).history(
    conversationId,
    { customerId: claims.customerId },
  );
  return {
    conversation: {
      id: history.conversation.id,
      status: history.conversation.status,
      assignedAgentId: history.conversation.assignedAgentId,
      handoffAt: history.conversation.handoffAt?.toISOString() ?? null,
      updatedAt: history.conversation.updatedAt.toISOString(),
      ticketId: null,
    },
    messages: history.messages.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      sources: Array.isArray(m.sources)
        ? m.sources
            .map((s) =>
              s && typeof s === "object" && !Array.isArray(s)
                ? { number: s.number, title: s.title }
                : null,
            )
            .filter(Boolean)
        : [],
    })),
  };
}
