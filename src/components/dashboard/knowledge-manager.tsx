"use client";
import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  FileText,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
  AlignLeft,
  AlertCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import type { KnowledgeSourceView } from "@/types/knowledge";

type Data = {
  sources: KnowledgeSourceView[];
  maxUploadBytes: number;
  embeddingsConfigured: boolean;
};

export function KnowledgeManager({ initial }: { initial: Data }) {
  const [data, setData] = useState(initial);
  const [mode, setMode] = useState<"upload" | "text">("upload");
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function refresh() {
    const response = await fetch("/api/knowledge-base", { cache: "no-store" });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error ?? "Could not refresh knowledge sources.");
    setData(result);
  }
  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    const timer = setInterval(() => {
      if (inFlight || document.hidden) return;
      inFlight = true;
      fetch("/api/knowledge-base", {
        cache: "no-store",
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok)
            throw new Error(
              "Could not update document status. Refresh to try again.",
            );
          return response.json();
        })
        .then((result) => {
          if (!controller.signal.aborted) setData(result);
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setNotice("Live status is unavailable. Use Refresh to try again.");
        })
        .finally(() => {
          inFlight = false;
        });
    }, 3000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, []);

  async function request(path: string, method: string, body?: object) {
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
  function selectFile(selected: File | null) {
    if (selected && selected.size > data.maxUploadBytes) {
      setError(
        `Choose a file smaller than ${Math.floor(data.maxUploadBytes / 1024 / 1024)} MB.`,
      );
      return;
    }
    if (selected && !/\.(pdf|docx|txt|md)$/i.test(selected.name)) {
      setError("Choose a PDF, DOCX, TXT, or MD file.");
      return;
    }
    setError("");
    setFile(selected);
    if (selected && !title)
      setTitle(selected.name.replace(/\.[^.]+$/, "").slice(0, 160));
  }
  async function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (mode === "text") {
        setStage("Saving text…");
        await request("/api/knowledge-base", "POST", { title, text });
      } else {
        if (!file) throw new Error("Choose a document to upload.");
        setStage("Preparing upload…");
        const digest = await crypto.subtle.digest(
          "SHA-256",
          await file.arrayBuffer(),
        );
        const checksum = btoa(String.fromCharCode(...new Uint8Array(digest)));
        const result = await request("/api/knowledge-base/uploads", "POST", {
          title,
          fileName: file.name,
          byteSize: file.size,
          checksum,
        });
        setStage("Uploading file…");
        const uploaded = await fetch(result.upload.url, {
          method: result.upload.method,
          headers: result.upload.headers,
          body: file,
          signal: AbortSignal.timeout(120000),
        });
        if (!uploaded.ok)
          throw new Error(
            "The file could not be uploaded. Check storage access, then delete the incomplete source and try again.",
          );
        setStage("Queueing document…");
        await request(
          `/api/knowledge-base/${result.source.id}/complete`,
          "POST",
        );
      }
      setTitle("");
      setText("");
      setFile(null);
      if (input.current) input.current.value = "";
      setNotice("Document added. Processing will continue in the background.");
      await refresh();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not add this document.",
      );
      await refresh().catch(() => {});
    } finally {
      setBusy(false);
      setStage("");
    }
  }
  async function action(id: string, kind: "delete" | "reprocess" | "complete") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(
        `/api/knowledge-base/${id}${kind === "delete" ? "" : `/${kind}`}`,
        kind === "delete" ? "DELETE" : "POST",
      );
      setConfirmDelete(null);
      await refresh();
      setNotice(
        kind === "delete"
          ? "Deletion queued. The source is no longer searchable."
          : "Document queued for processing.",
      );
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "This action could not be completed.",
      );
    } finally {
      setBusy(false);
    }
  }
  const sources = data.sources;
  const ready = sources.filter((source) => source.status === "READY");
  return (
    <div className="space-y-6">
      {!data.embeddingsConfigured && (
        <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
          <AlertCircle size={19} className="mt-0.5 shrink-0" />
          <p>
            Document processing needs an OpenAI API key. Add{" "}
            <code>OPENAI_API_KEY</code> to the application and worker
            environment, restart them, then retry any failed sources.
          </p>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          {
            label: "Documents",
            value: sources.filter((source) => !source.deleting).length,
            icon: FileText,
          },
          { label: "Ready to use", value: ready.length, icon: Check },
          {
            label: "Searchable passages",
            value: ready.reduce((sum, source) => sum + source.chunkCount, 0),
            icon: BookOpen,
          },
        ].map(({ label, value, icon: Icon }) => (
          <div
            key={label}
            className="rounded-xl border border-border bg-card p-5"
          >
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              {label}
              <Icon size={16} />
            </div>
            <p className="mt-3 text-2xl font-semibold">{value}</p>
          </div>
        ))}
      </div>
      <section className="rounded-xl border border-border bg-card p-6">
        <div
          className="mb-6 flex flex-wrap gap-2"
          role="group"
          aria-label="Add source type"
        >
          <Button
            variant={mode === "upload" ? "default" : "outline"}
            size="sm"
            disabled={busy}
            onClick={() => setMode("upload")}
          >
            <Upload size={14} />
            Upload a file
          </Button>
          <Button
            variant={mode === "text" ? "default" : "outline"}
            size="sm"
            disabled={busy}
            onClick={() => setMode("text")}
          >
            <AlignLeft size={14} />
            Paste text
          </Button>
        </div>
        <form onSubmit={add} className="space-y-5">
          <label className="form-label">
            Document title
            <input
              className="field"
              name="title"
              required
              maxLength={160}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="e.g. Returns & refunds policy"
              disabled={busy}
            />
          </label>
          {mode === "upload" ? (
            <div
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                if (!busy) selectFile(event.dataTransfer.files[0] ?? null);
              }}
              className="rounded-xl border border-dashed border-[#b4cbbd] bg-[#f7faf8] p-7 text-center"
            >
              <Upload size={25} className="mx-auto text-primary" />
              <p className="mt-3 text-sm font-medium">
                {file ? file.name : "Drop your document here"}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                PDF, DOCX, TXT, or Markdown · Up to{" "}
                {Math.floor(data.maxUploadBytes / 1024 / 1024)} MB
              </p>
              <input
                ref={input}
                aria-label="Document file"
                type="file"
                accept=".pdf,.docx,.txt,.md"
                className="sr-only"
                disabled={busy}
                onChange={(event) =>
                  selectFile(event.target.files?.[0] ?? null)
                }
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-4"
                disabled={busy}
                onClick={() => input.current?.click()}
              >
                {file ? "Choose another file" : "Browse files"}
              </Button>
            </div>
          ) : (
            <label className="form-label">
              Document text
              <textarea
                className="field h-48 resize-y py-3 leading-6"
                name="text"
                placeholder="Paste your support documentation here…"
                required
                maxLength={100000}
                value={text}
                disabled={busy}
                onChange={(event) => setText(event.target.value)}
              />
              <span className="text-xs font-normal text-muted-foreground">
                Up to 100,000 characters. Plain text and Markdown headings are
                supported.
              </span>
            </label>
          )}
          <Button type="submit" disabled={busy || (mode === "upload" && !file)}>
            {busy ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <Upload size={15} />
            )}
            {busy ? stage || "Working…" : "Add document"}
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
      {notice && (
        <p
          role="status"
          className="rounded-lg bg-[#edf4ef] p-4 text-sm text-primary"
        >
          {notice}
        </p>
      )}
      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex items-center justify-between gap-4 border-b border-border p-6">
          <div>
            <h2 className="font-semibold">Your documents</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Status updates automatically while this page is open.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() =>
              refresh()
                .then(() => setNotice(""))
                .catch((error) => setError(error.message))
            }
          >
            <RefreshCw size={14} />
            Refresh
          </Button>
        </div>
        {sources.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <BookOpen size={30} className="mx-auto text-[#9ab6a6]" />
            <h3 className="mt-4 font-medium">
              A place for what your team knows.
            </h3>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-muted-foreground">
              Add your first document above. Product guides, shipping policies,
              and frequently asked questions are a great start.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {sources.map((source) => (
              <article
                key={source.id}
                aria-label={source.title}
                className="p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex min-w-0 gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                      <FileText size={19} />
                    </span>
                    <div className="min-w-0">
                      <h3 className="break-all text-sm font-medium">
                        {source.title}
                      </h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {source.type === "TEXT" ? "Pasted text" : source.format}{" "}
                        · {sizeLabel(source.byteSize)}
                        {source.status === "READY"
                          ? ` · ${source.chunkCount} passages`
                          : ""}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ${source.status === "READY" ? "bg-emerald-50 text-emerald-700" : source.status === "FAILED" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}
                  >
                    {["PENDING", "PROCESSING", "DELETING"].includes(
                      source.status,
                    ) &&
                      source.uploaded && (
                        <Loader2 size={11} className="animate-spin" />
                      )}
                    {source.status === "PENDING"
                      ? source.uploaded
                        ? "Queued"
                        : "Awaiting upload"
                      : source.status === "PROCESSING"
                        ? "Processing"
                        : source.status === "DELETING"
                          ? "Deleting"
                          : source.status === "READY"
                            ? "Ready"
                            : "Failed"}
                  </span>
                </div>
                {source.error && (
                  <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs leading-5 text-red-800">
                    {source.error}
                    {source.status === "PENDING"
                      ? " Retrying automatically."
                      : ""}
                  </p>
                )}
                <div className="mt-4 flex flex-wrap items-center gap-4">
                  {!source.deleting &&
                    source.uploaded &&
                    ["READY", "FAILED"].includes(source.status) && (
                      <button
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-primary disabled:opacity-50"
                        onClick={() => action(source.id, "reprocess")}
                      >
                        <RefreshCw size={13} />
                        {source.status === "FAILED"
                          ? "Retry processing"
                          : "Re-process"}
                      </button>
                    )}
                  {!source.deleting &&
                    !source.uploaded &&
                    source.type === "UPLOAD" && (
                      <button
                        disabled={busy}
                        className="text-xs font-medium text-primary disabled:opacity-50"
                        onClick={() => action(source.id, "complete")}
                      >
                        Complete upload
                      </button>
                    )}
                  {confirmDelete === source.id ? (
                    <>
                      <span className="text-xs text-muted-foreground">
                        Delete this document and its passages?
                      </span>
                      <button
                        className="text-xs font-medium text-red-700 disabled:opacity-50"
                        disabled={busy}
                        onClick={() => action(source.id, "delete")}
                      >
                        Confirm delete
                      </button>
                      <button
                        className="text-xs text-muted-foreground"
                        onClick={() => setConfirmDelete(null)}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      disabled={busy || source.status === "DELETING"}
                      className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-red-700 disabled:opacity-50"
                      onClick={() => setConfirmDelete(source.id)}
                    >
                      <Trash2 size={13} />
                      {source.deleting ? "Retry deletion" : "Delete"}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function sizeLabel(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
}
