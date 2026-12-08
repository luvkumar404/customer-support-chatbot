import { AppError } from "@/lib/errors";
import type { Actor, Role } from "@/types/auth";

export const permissions = {
  "organization:read": ["OWNER", "ADMIN", "AGENT"],
  "organization:update": ["OWNER", "ADMIN"],
  "organization:delete": ["OWNER"],
  "members:read": ["OWNER", "ADMIN"],
  "members:remove": ["OWNER", "ADMIN"],
  "members:role": ["OWNER"],
  "invitations:manage": ["OWNER", "ADMIN"],
  "knowledge:manage": ["OWNER", "ADMIN"],
  "chat:test": ["OWNER", "ADMIN"],
  "conversations:manage": ["OWNER", "ADMIN", "AGENT"],
  "tickets:manage": ["OWNER", "ADMIN", "AGENT"],
  "analytics:read": ["OWNER", "ADMIN"],
} as const satisfies Record<string, readonly Role[]>;

export type Action = keyof typeof permissions;

export function can(role: Role, action: Action) {
  return (permissions[action] as readonly Role[]).includes(role);
}

export function authorize(
  actor: Actor,
  action: Action,
  resource: { organizationId: string },
) {
  if (
    actor.organizationId !== resource.organizationId ||
    !can(actor.role, action)
  ) {
    throw new AppError(
      403,
      "You do not have permission to perform this action.",
    );
  }
}
