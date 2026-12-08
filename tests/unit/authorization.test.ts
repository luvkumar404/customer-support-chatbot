import { describe, expect, it } from "vitest";
import { authorize, can, type Action } from "@/lib/authorization";
import type { Actor, Role } from "@/types/auth";

const matrix: Record<Action, Role[]> = {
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
};

describe("RBAC matrix", () => {
  for (const role of ["OWNER", "ADMIN", "AGENT"] as const) {
    for (const [action, allowed] of Object.entries(matrix) as [
      Action,
      Role[],
    ][]) {
      const actor: Actor = {
        userId: "user-a",
        membershipId: "member-a",
        organizationId: "org-a",
        role,
      };
      it(`${role}: ${action} is ${allowed.includes(role) ? "allowed" : "denied"}`, () => {
        expect(can(role, action)).toBe(allowed.includes(role));
        if (allowed.includes(role))
          expect(() =>
            authorize(actor, action, { organizationId: "org-a" }),
          ).not.toThrow();
        else
          expect(() =>
            authorize(actor, action, { organizationId: "org-a" }),
          ).toThrow();
      });
      it(`${role}: ${action} never crosses tenants`, () => {
        expect(() =>
          authorize(actor, action, { organizationId: "org-b" }),
        ).toThrow();
      });
    }
  }
});
