"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { LogOut } from "lucide-react";
export function AccountMenu({
  currentId,
  organizations,
}: {
  currentId: string;
  organizations: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function switchOrganization(id: string) {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/organizations/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId: id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      router.push("/dashboard");
      router.refresh();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not switch workspace.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="space-y-3">
      {organizations.length > 1 && (
        <label className="block text-xs text-white/60">
          Switch workspace
          <select
            aria-label="Switch workspace"
            className="mt-2 w-full rounded-md border border-white/20 bg-[#193f33] p-2 text-sm text-white"
            value={currentId}
            disabled={pending}
            onChange={(event) => switchOrganization(event.target.value)}
          >
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {error && (
        <p role="alert" className="text-xs text-amber-200">
          {error}
        </p>
      )}
      <button
        onClick={() => signOut({ redirectTo: "/login" })}
        className="flex w-full items-center gap-2 rounded-md py-2 text-xs text-white/60 hover:text-white"
      >
        <LogOut size={14} />
        Sign out
      </button>
    </div>
  );
}
