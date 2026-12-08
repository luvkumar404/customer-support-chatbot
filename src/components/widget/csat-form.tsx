"use client";
import { useEffect, useState } from "react";
export function CsatForm({
  token,
  conversationId,
}: {
  token: string;
  conversationId: string;
}) {
  const [score, setScore] = useState("5"),
    [comment, setComment] = useState(""),
    [saved, setSaved] = useState(false),
    [loading, setLoading] = useState(true),
    [pending, setPending] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/widget/csat", {
      method: "POST",
      body: JSON.stringify({ conversationId }),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      signal: controller.signal,
    })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        setSaved(d.score !== null);
        setLoading(false);
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [token, conversationId]);
  if (loading) return <p role="status">Loading feedback…</p>;
  if (saved)
    return (
      <p role="status" className="text-sm">
        Thank you for your feedback.
      </p>
    );
  return (
    <form
      className="space-y-2 rounded-lg border p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        setError("");
        try {
          const r = await fetch("/api/widget/csat", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              conversationId,
              score: Number(score),
              comment,
            }),
          });
          const d = await r.json();
          if (!r.ok) throw new Error(d.error);
          setSaved(true);
        } catch (e) {
          setError(e instanceof Error ? e.message : "Could not save feedback.");
        } finally {
          setPending(false);
        }
      }}
    >
      <label className="form-label text-xs">
        How was your support experience?
        <select
          className="field"
          value={score}
          onChange={(e) => setScore(e.target.value)}
        >
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>
              {n} / 5{n === 5 ? " · Excellent" : n === 1 ? " · Poor" : ""}
            </option>
          ))}
        </select>
      </label>
      <label className="form-label text-xs">
        Comment (optional)
        <textarea
          className="field"
          maxLength={1000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="text-xs">
          {error}
        </p>
      )}
      <button disabled={pending} className="text-sm underline">
        {pending ? "Saving…" : "Send feedback"}
      </button>
    </form>
  );
}
