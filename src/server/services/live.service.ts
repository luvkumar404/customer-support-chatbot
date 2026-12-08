import { getToken } from "next-auth/jwt";
import { getAuthEnv } from "@/lib/env";
import { authorize } from "@/lib/authorization";
import { AppError } from "@/lib/errors";
import { verifyCustomerSocketToken } from "@/lib/live-token";
import { identityRepository } from "@/server/repositories/identity.repository";
import { WidgetRepository } from "@/server/repositories/widget.repository";
import { LiveRepository } from "@/server/repositories/live.repository";
import { publicWidget } from "@/server/services/widget.service";
import {
  messageInput,
  availabilityInput,
  transitionInput,
} from "@/schemas/live";
import type { Actor } from "@/types/auth";
import type {
  LivePrincipal,
  LiveSnapshot,
  ConversationSummary,
} from "@/types/live";

export async function validatePrincipal(
  principal: LivePrincipal,
): Promise<LivePrincipal> {
  if (principal.expiresAt <= Math.floor(Date.now() / 1000))
    throw new AppError(401, "Reconnect to continue live chat.");
  if (principal.kind === "agent") {
    const member = await identityRepository.membership(
      principal.actor.userId,
      principal.actor.organizationId,
    );
    if (!member || member.id !== principal.actor.membershipId)
      throw new AppError(401, "Your workspace access has changed.");
    const actor = { ...principal.actor, role: member.role };
    authorize(actor, "conversations:manage", {
      organizationId: actor.organizationId,
    });
    return { ...principal, actor };
  }
  const widget = await publicWidget(principal.key, principal.origin);
  if (
    widget.organizationId !== principal.organizationId ||
    !(await new WidgetRepository(principal.organizationId).customer(
      principal.customerId,
      principal.origin,
    ))
  )
    throw new AppError(401, "Your support session is unavailable.");
  return principal;
}
export async function authenticateLive(
  auth: unknown,
  cookie: string,
): Promise<LivePrincipal> {
  if (!auth || typeof auth !== "object" || !("kind" in auth))
    throw new AppError(401, "Authentication is required.");
  if (
    auth.kind === "customer" &&
    "token" in auth &&
    typeof auth.token === "string"
  )
    return validatePrincipal({
      kind: "customer",
      ...verifyCustomerSocketToken(auth.token),
    });
  if (auth.kind !== "agent")
    throw new AppError(401, "Authentication is required.");
  const env = getAuthEnv();
  const token = await getToken({
    req: { headers: { cookie } },
    secret: env.AUTH_SECRET,
    secureCookie: new URL(env.AUTH_URL).protocol === "https:",
  });
  if (!token?.sub || typeof token.organizationId !== "string" || !token.exp)
    throw new AppError(401, "Sign in to continue.");
  const member = await identityRepository.membership(
    token.sub,
    token.organizationId,
  );
  if (!member) throw new AppError(401, "Workspace access is required.");
  return validatePrincipal({
    kind: "agent",
    actor: {
      userId: token.sub,
      membershipId: member.id,
      organizationId: member.organizationId,
      role: member.role,
    },
    expiresAt: token.exp,
  });
}
export function organizationOf(p: LivePrincipal) {
  return p.kind === "agent" ? p.actor.organizationId : p.organizationId;
}
export function agentPrincipal(actor: Actor): LivePrincipal {
  authorize(actor, "conversations:manage", {
    organizationId: actor.organizationId,
  });
  return {
    kind: "agent",
    actor,
    expiresAt: Math.floor(Date.now() / 1000) + 300,
  };
}
export function summarize(c: {
  id: string;
  status: ConversationSummary["status"];
  assignedAgentId: string | null;
  handoffAt: Date | null;
  updatedAt: Date;
  ticket?: { id: string } | null;
}): ConversationSummary {
  return {
    id: c.id,
    status: c.status,
    assignedAgentId: c.assignedAgentId,
    handoffAt: c.handoffAt?.toISOString() ?? null,
    updatedAt: c.updatedAt.toISOString(),
    ticketId: c.ticket?.id ?? null,
  };
}
export async function getLiveSnapshot(
  principal: LivePrincipal,
  id: string,
): Promise<LiveSnapshot> {
  const p = await validatePrincipal(principal);
  const c = await new LiveRepository(organizationOf(p)).snapshot(id, p);
  return {
    conversation: summarize(c),
    messages: c.messages.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      sources: Array.isArray(m.sources)
        ? m.sources.flatMap((s) =>
            s &&
            typeof s === "object" &&
            !Array.isArray(s) &&
            typeof s.number === "number" &&
            typeof s.title === "string"
              ? [{ number: s.number, title: s.title }]
              : [],
          )
        : [],
    })),
  };
}
export async function inbox(principal: LivePrincipal) {
  const p = await validatePrincipal(principal);
  if (p.kind !== "agent") throw new AppError(403, "Agent access is required.");
  const repo = new LiveRepository(p.actor.organizationId);
  return {
    conversations: (await repo.list()).map(summarize),
    profile: await repo.profile(p.actor.membershipId),
    membershipId: p.actor.membershipId,
  };
}
export async function setAvailability(
  principal: LivePrincipal,
  input: unknown,
) {
  const p = await validatePrincipal(principal);
  if (p.kind !== "agent") throw new AppError(403, "Agent access is required.");
  const data = availabilityInput.parse(input);
  return new LiveRepository(p.actor.organizationId).availability(
    p.actor.membershipId,
    data.status,
    data.maxConcurrent,
  );
}
export async function sendLiveMessage(
  principal: LivePrincipal,
  input: unknown,
) {
  const p = await validatePrincipal(principal);
  const data = messageInput.parse(input);
  await new LiveRepository(organizationOf(p)).send(p, data);
  return getLiveSnapshot(p, data.conversationId);
}
export async function transitionConversation(
  principal: LivePrincipal,
  input: unknown,
) {
  const p = await validatePrincipal(principal);
  if (p.kind !== "agent") throw new AppError(403, "Agent access is required.");
  const data = transitionInput.parse(input);
  await new LiveRepository(p.actor.organizationId).transition(
    p.actor.membershipId,
    p.actor.role !== "AGENT",
    data.conversationId,
    data.action,
  );
  return getLiveSnapshot(p, data.conversationId);
}
