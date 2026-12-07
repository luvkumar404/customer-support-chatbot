import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { getAuthEnv } from "@/lib/env";
import { authenticateCredentials } from "@/server/services/auth.service";
import { identityRepository } from "@/server/repositories/identity.repository";
import { consumeLoginAttempt } from "@/server/services/login-limit.service";
import { logger } from "@/lib/logger";

export const {
  handlers,
  auth,
  signIn,
  signOut,
  unstable_update: updateSession,
} = NextAuth(() => ({
  secret: getAuthEnv().AUTH_SECRET,
  trustHost: true,
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
  pages: { signIn: "/login", error: "/login" },
  providers: [
    Credentials({
      credentials: { email: { type: "email" }, password: { type: "password" } },
      async authorize(credentials) {
        if (
          typeof credentials.email !== "string" ||
          credentials.email.length > 254
        )
          return null;
        if (!(await consumeLoginAttempt(credentials.email))) return null;
        return authenticateCredentials(credentials);
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      if (user && typeof user.organizationId === "string")
        token.organizationId = user.organizationId;
      // Only a membership owned by the signed-in user may become the active tenant.
      if (
        trigger === "update" &&
        token.sub &&
        typeof session?.user?.organizationId === "string"
      ) {
        const membership = await identityRepository.membership(
          token.sub,
          session.user.organizationId,
        );
        if (membership) token.organizationId = membership.organizationId;
      }
      return token;
    },
    async session({ session, token }) {
      session.organization = null;
      if (!token.sub) return session;
      session.user.id = token.sub;
      const membership =
        typeof token.organizationId === "string"
          ? await identityRepository.membership(token.sub, token.organizationId)
          : null;
      if (membership) {
        session.user = { ...session.user, ...membership.user };
        session.organization = {
          id: membership.organizationId,
          name: membership.organization.name,
          slug: membership.organization.slug,
          membershipId: membership.id,
          role: membership.role,
        };
      }
      return session;
    },
  },
  logger: {
    error() {
      logger.warn({ code: "AUTH_ERROR" }, "Authentication request failed");
    },
    warn(code) {
      logger.warn({ code }, "Authentication warning");
    },
    debug() {},
  },
}));
