import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/types/auth";

export async function requireSession() {
  const session = await auth();
  if (!session?.user?.id || !session.organization)
    throw new AppError(401, "Sign in to continue.");
  return session;
}

export async function requireActor(): Promise<Actor> {
  const session = await requireSession();
  return {
    userId: session.user.id,
    membershipId: session.organization!.membershipId,
    organizationId: session.organization!.id,
    role: session.organization!.role,
  };
}

export async function requireDashboardSession() {
  try {
    return await requireSession();
  } catch (error) {
    if (error instanceof AppError && error.status === 401) redirect("/login");
    throw error;
  }
}

export async function requireDashboardActor(): Promise<Actor> {
  const session = await requireDashboardSession();
  const org = session.organization!;
  return {
    userId: session.user.id,
    membershipId: org.membershipId,
    organizationId: org.id,
    role: org.role,
  };
}
