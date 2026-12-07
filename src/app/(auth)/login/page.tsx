import Link from "next/link";
import { AuthForm } from "@/components/auth/auth-form";
import { AuthShell } from "@/components/auth/auth-shell";
export default function LoginPage() {
  return (
    <AuthShell
      title="Welcome back."
      subtitle="Sign in to your team’s support workspace."
      footer={
        <>
          New to Relay?{" "}
          <Link
            href="/register"
            className="font-medium text-primary hover:underline"
          >
            Create a workspace
          </Link>
        </>
      }
    >
      <AuthForm mode="login" />
    </AuthShell>
  );
}
