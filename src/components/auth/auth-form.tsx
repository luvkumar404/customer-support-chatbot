"use client";
import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { ArrowRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

const subscribe = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

export function AuthForm({
  mode,
  inviteEmail,
  token,
}: {
  mode: "login" | "register" | "invite";
  inviteEmail?: string;
  token?: string;
}) {
  const router = useRouter();
  const ready = useSyncExternalStore(subscribe, clientReady, serverReady);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const email = inviteEmail ?? String(form.get("email"));
    const password = String(form.get("password"));
    try {
      if (mode !== "login") {
        const input =
          mode === "invite"
            ? { token, name: form.get("name"), password }
            : {
                name: form.get("name"),
                email,
                password,
                organizationName: form.get("organizationName"),
              };
        const response = await fetch(
          mode === "invite" ? "/api/invitations/accept" : "/api/auth/register",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(input),
          },
        );
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.error ?? "Could not create your account.");
        setCreated(true);
      }
      const result = await signIn("credentials", {
        email,
        password,
        redirect: false,
        redirectTo: "/dashboard",
      });
      if (result?.error)
        throw new Error(
          mode === "login"
            ? "Email or password is incorrect, or sign-in attempts are temporarily limited."
            : "Your account was created. Please sign in to continue.",
        );
      router.push("/dashboard");
      router.refresh();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not connect. Please try again.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <form method="post" onSubmit={submit} className="space-y-5">
      {mode !== "login" && (
        <label className="form-label">
          Full name
          <input
            className="field"
            name="name"
            autoComplete="name"
            required
            minLength={2}
            maxLength={80}
            placeholder="Alex Morgan"
          />
        </label>
      )}
      {mode === "register" && (
        <label className="form-label">
          Organization name
          <input
            className="field"
            name="organizationName"
            autoComplete="organization"
            required
            minLength={2}
            maxLength={100}
            placeholder="Acme Support"
          />
        </label>
      )}
      <label className="form-label">
        Email address
        <input
          className="field"
          type="email"
          name="email"
          autoComplete="email"
          required
          maxLength={254}
          defaultValue={inviteEmail}
          readOnly={mode === "invite"}
          placeholder="you@company.com"
        />
      </label>
      <label className="form-label">
        Password
        <input
          className="field"
          type="password"
          name="password"
          aria-label="Password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          required
          minLength={mode === "login" ? 1 : 12}
          maxLength={72}
          placeholder={
            mode === "login" ? "Your password" : "At least 12 characters"
          }
        />
        {mode !== "login" && (
          <span className="text-xs font-normal text-muted-foreground">
            Use 12–72 characters. Spaces are welcome.
          </span>
        )}
      </label>
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      {created && error ? (
        <Button asChild className="w-full">
          <Link href="/login">
            Continue to sign in
            <ArrowRight size={16} />
          </Link>
        </Button>
      ) : (
        <Button className="w-full" type="submit" disabled={!ready || pending}>
          {pending && <Loader2 size={16} className="animate-spin" />}
          {pending
            ? "Please wait…"
            : mode === "login"
              ? "Sign in"
              : mode === "invite"
                ? "Create account & join"
                : "Create your workspace"}
          {!pending && <ArrowRight size={16} />}
        </Button>
      )}
    </form>
  );
}
