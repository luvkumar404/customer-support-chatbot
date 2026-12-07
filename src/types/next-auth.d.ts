import type { DefaultSession } from "next-auth";
import type { OrganizationSession } from "@/types/auth";

declare module "next-auth" {
  interface Session {
    user: { id: string } & DefaultSession["user"];
    organization: OrganizationSession | null;
  }
  interface User {
    organizationId?: string;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    organizationId?: string;
  }
}
