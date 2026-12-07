"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/button";
export function JoinTeam({
  token,
  email,
  currentEmail,
}: {
  token: string;
  email: string;
  currentEmail: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function join() {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/invitations/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      router.push("/dashboard");
      router.refresh();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not accept invitation.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="space-y-5">
      <p className="text-sm leading-6 text-muted-foreground">
        Signed in as <strong className="text-foreground">{currentEmail}</strong>
        .
      </p>
      {currentEmail === email ? (
        <Button className="w-full" onClick={join} disabled={pending}>
          {pending ? "Joining…" : "Join this team"}
        </Button>
      ) : (
        <p
          role="alert"
          className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900"
        >
          This invitation is for {email}. Sign out and use that address to
          continue.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <Button
        variant="outline"
        className="w-full"
        onClick={() => signOut({ redirectTo: `/invite/${token}` })}
      >
        Sign out & use another account
      </Button>
    </div>
  );
}
