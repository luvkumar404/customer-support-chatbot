import Link from "next/link";
import { auth } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { getInvitationPreview } from "@/server/services/auth.service";
import { AuthShell } from "@/components/auth/auth-shell";
import { AuthForm } from "@/components/auth/auth-form";
import { JoinTeam } from "@/components/auth/join-team";
export default async function InvitationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  let invitation;
  try {
    invitation = await getInvitationPreview(token);
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return (
      <AuthShell
        title="This link is no longer available."
        subtitle="Your invitation may have expired, been revoked, or already been accepted."
      >
        <p className="text-sm leading-6 text-muted-foreground">
          Ask your team administrator for a new invitation.
        </p>
        <Link
          href="/login"
          className="mt-6 inline-block text-sm font-medium text-primary"
        >
          Back to sign in
        </Link>
      </AuthShell>
    );
  }
  const session = await auth();
  return (
    <AuthShell
      title={`Join ${invitation.organizationName}.`}
      subtitle="You’re invited to join the support team as an agent."
      footer={
        !session?.user.id && (
          <>
            Already have an account?{" "}
            <Link className="font-medium text-primary" href="/login">
              Sign in
            </Link>
            , then reopen this invitation.
          </>
        )
      }
    >
      {session?.user.id ? (
        <JoinTeam
          token={token}
          email={invitation.email}
          currentEmail={session.user.email ?? ""}
        />
      ) : (
        <AuthForm mode="invite" token={token} inviteEmail={invitation.email} />
      )}
    </AuthShell>
  );
}
