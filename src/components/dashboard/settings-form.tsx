"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
export function SettingsForm({ name, slug }: { name: string; slug: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage("");
    setError("");
    const data = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/organizations/current", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: data.get("name") }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage("Workspace settings saved.");
      router.refresh();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not save settings.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <form onSubmit={save} className="max-w-xl space-y-6">
      <label className="form-label">
        Organization name
        <input
          className="field"
          name="name"
          defaultValue={name}
          required
          minLength={2}
          maxLength={100}
        />
      </label>
      <label className="form-label">
        Workspace slug
        <input
          className="field bg-muted text-muted-foreground"
          value={slug}
          readOnly
        />
        <span className="text-xs font-normal text-muted-foreground">
          A stable identifier for your organization.
        </span>
      </label>
      {message && (
        <p role="status" className="text-sm text-primary">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save changes"}
      </Button>
    </form>
  );
}
