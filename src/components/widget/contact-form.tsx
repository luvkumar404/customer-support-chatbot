"use client";
import { useRef, useState } from "react";
export function ContactForm({
  token,
  conversationId,
  onSaved,
  disabled,
}: {
  token: string;
  conversationId: string;
  onSaved: (id: string) => void;
  disabled: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const request = useRef<{ body: string; id: string } | null>(null);
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    setNotice("");
    const form = new FormData(event.currentTarget);
    const input = {
      ...(conversationId ? { conversationId } : {}),
      name: String(form.get("name")),
      email: String(form.get("email")),
      message: String(form.get("message")),
    };
    const body = JSON.stringify(input);
    if (request.current?.body !== body)
      request.current = { body, id: crypto.randomUUID() };
    try {
      const response = await fetch("/api/widget/contact", {
        method: "POST",
        credentials: "omit",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ...input, requestId: request.current.id }),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(
          `${result.error}${response.headers.get("retry-after") ? ` Try again in ${response.headers.get("retry-after")} seconds.` : ""}`,
        );
      onSaved(result.conversationId);
      setNotice(
        "Your follow-up request is saved. The team can use your email to contact you.",
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not save your contact details.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <form
      onSubmit={save}
      className="space-y-3 rounded-xl border bg-muted/30 p-4"
    >
      <h2 className="text-sm font-semibold">Request a follow-up</h2>
      <p className="text-xs leading-5 text-muted-foreground">
        Your details will be shared with this support team for follow-up.
      </p>
      <label className="form-label text-xs">
        Your name
        <input
          name="name"
          className="field"
          autoComplete="name"
          minLength={2}
          maxLength={80}
          required
          disabled={pending || disabled}
        />
      </label>
      <label className="form-label text-xs">
        Contact email
        <input
          name="email"
          type="email"
          className="field"
          autoComplete="email"
          maxLength={254}
          required
          disabled={pending || disabled}
        />
      </label>
      <label className="form-label text-xs">
        Follow-up message
        <textarea
          name="message"
          className="field min-h-20 py-2"
          maxLength={2000}
          disabled={pending || disabled}
        />
      </label>
      {error && (
        <p role="alert" className="text-xs text-red-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-xs text-primary">
          {notice}
        </p>
      )}
      <button
        type="submit"
        className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
        disabled={pending || disabled}
      >
        {pending ? "Saving..." : "Save contact details"}
      </button>
    </form>
  );
}
