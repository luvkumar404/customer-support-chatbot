"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Plus, Users, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Role } from "@/types/auth";

type Member = {
  id: string;
  role: Role;
  user: { id: string; name: string; email: string };
};
type Invite = { id: string; email: string; status: string; expiresAt: string };

export function TeamManager({
  members,
  invitations,
  role,
  ownMembershipId,
}: {
  members: Member[];
  invitations: Invite[];
  role: Role;
  ownMembershipId: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  async function mutate(path: string, method: string, body?: object) {
    const response = await fetch(path, {
      method,
      headers: { "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error ?? "Could not complete this action.");
    return result;
  }
  async function run(action: () => Promise<void>) {
    setPending(true);
    setError("");
    setMessage("");
    try {
      await action();
      router.refresh();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Could not connect. Try again.",
      );
    } finally {
      setPending(false);
    }
  }
  async function invite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const email = new FormData(form).get("email");
    setInviteUrl("");
    setCopied(false);
    await run(async () => {
      const result = await mutate("/api/invitations", "POST", { email });
      setInviteUrl(result.acceptUrl);
      setMessage(
        result.delivery === "email"
          ? "Invitation email sent. You can also share the link below."
          : result.delivery === "failed"
            ? "Email delivery failed. Share this invitation link directly."
            : "Invitation created. SMTP is not configured; share this link with your teammate.",
      );
      form.reset();
    });
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card p-6">
        <div className="flex items-center gap-2">
          <Plus size={18} className="text-primary" />
          <h2 className="font-semibold">Invite a teammate</h2>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          New teammates join as agents. Invitations expire after seven days.
        </p>
        <form onSubmit={invite} className="mt-5 flex flex-wrap items-end gap-3">
          <label className="form-label min-w-0 flex-1">
            Teammate’s email
            <input
              className="field"
              name="email"
              type="email"
              placeholder="teammate@company.com"
              required
              maxLength={254}
            />
          </label>
          <Button type="submit" disabled={pending}>
            {pending ? "Working…" : "Create invitation"}
            <Plus size={15} />
          </Button>
        </form>
      </section>
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 p-4 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      {message && (
        <p
          role="status"
          className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800"
        >
          {message}
        </p>
      )}
      {inviteUrl && (
        <section className="rounded-xl border border-primary/20 bg-card p-5">
          <label className="form-label">
            Invitation link
            <input
              aria-label="Invitation link"
              className="field"
              value={inviteUrl}
              readOnly
              onFocus={(event) => event.target.select()}
            />
          </label>
          <div className="mt-3 flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              Only the invited email address can use this link.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(inviteUrl);
                  setCopied(true);
                } catch {
                  setError("Select and copy the invitation link manually.");
                }
              }}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? "Copied" : "Copy link"}
            </Button>
          </div>
        </section>
      )}
      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex items-center gap-2 border-b border-border p-6">
          <Users size={18} className="text-primary" />
          <h2 className="font-semibold">Your team</h2>
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            {members.length}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-6 py-3 font-medium">Member</th>
                <th className="px-6 py-3 font-medium">Role</th>
                <th className="px-6 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {members.map((member) => (
                <tr key={member.id}>
                  <td className="px-6 py-4">
                    <p className="font-medium">
                      {member.user.name}
                      {member.id === ownMembershipId && (
                        <span className="ml-2 text-xs font-normal text-muted-foreground">
                          You
                        </span>
                      )}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {member.user.email}
                    </p>
                  </td>
                  <td className="px-6 py-4">
                    {role === "OWNER" && member.role !== "OWNER" ? (
                      <select
                        aria-label={`Role for ${member.user.email}`}
                        className="rounded-md border border-border bg-card p-2 text-xs"
                        value={member.role}
                        disabled={pending}
                        onChange={(event) =>
                          run(async () => {
                            await mutate(`/api/agents/${member.id}`, "PATCH", {
                              role: event.target.value,
                            });
                            setMessage("Team member role updated.");
                          })
                        }
                      >
                        <option value="AGENT">Agent</option>
                        <option value="ADMIN">Admin</option>
                      </select>
                    ) : (
                      <span className="rounded-full bg-muted px-2.5 py-1 text-xs">
                        {member.role.charAt(0) +
                          member.role.slice(1).toLowerCase()}
                      </span>
                    )}
                  </td>
                  <td className="px-6 py-4 text-right">
                    {member.id !== ownMembershipId &&
                      member.role !== "OWNER" &&
                      (role === "OWNER" || member.role === "AGENT") &&
                      (confirmRemove === member.id ? (
                        <div className="flex justify-end gap-3">
                          <button
                            className="text-xs font-medium text-red-700 disabled:opacity-50"
                            disabled={pending}
                            onClick={() =>
                              run(async () => {
                                await mutate(
                                  `/api/agents/${member.id}`,
                                  "DELETE",
                                );
                                setConfirmRemove(null);
                                setMessage("Team member removed.");
                              })
                            }
                          >
                            Confirm removal
                          </button>
                          <button
                            className="text-xs text-muted-foreground"
                            onClick={() => setConfirmRemove(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          disabled={pending}
                          className="text-xs text-muted-foreground hover:text-red-700 disabled:opacity-50"
                          onClick={() => setConfirmRemove(member.id)}
                        >
                          Remove
                        </button>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="border-b border-border p-6">
          <h2 className="font-semibold">Invitations</h2>
        </div>
        {invitations.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">
            No invitations yet. Bring your first teammate on board above.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {invitations.map((invite) => (
              <div
                key={invite.id}
                className="flex flex-wrap items-center justify-between gap-3 px-6 py-4"
              >
                <div>
                  <p className="text-sm">{invite.email}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {invite.status} · Expires {invite.expiresAt}
                  </p>
                </div>
                {invite.status === "Pending" && (
                  <button
                    disabled={pending}
                    className="text-xs text-muted-foreground hover:text-red-700 disabled:opacity-50"
                    onClick={() =>
                      run(async () => {
                        await mutate(`/api/invitations/${invite.id}`, "DELETE");
                        setMessage("Invitation revoked.");
                        setInviteUrl("");
                      })
                    }
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
