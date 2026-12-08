"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { WidgetSettings as Settings } from "@/schemas/widget";
export function WidgetSettings({
  initial,
  widgetKey,
  appOrigin,
}: {
  initial: Settings;
  widgetKey: string;
  appOrigin: string;
}) {
  const [settings, setSettings] = useState(initial);
  const [origins, setOrigins] = useState(initial.allowedOrigins.join("\n"));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const snippet = `<script src="${appOrigin}/widget.js" data-key="${widgetKey}" async></script>`;
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/widget/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...settings,
          allowedOrigins: origins
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setSettings(result.settings);
      setNotice("Widget settings saved.");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not save widget settings.",
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="grid gap-7 lg:grid-cols-[1fr_300px]">
      <form onSubmit={save} className="space-y-5">
        <label className="flex items-center gap-3 text-sm font-medium">
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(e) =>
              setSettings({ ...settings, enabled: e.target.checked })
            }
          />
          Enable website widget
        </label>
        <label className="form-label">
          Allowed website origins
          <textarea
            className="field min-h-28 py-3"
            value={origins}
            onChange={(e) => setOrigins(e.target.value)}
            placeholder={"https://example.com\nhttp://localhost:8080"}
          />
          <span className="text-xs font-normal text-muted-foreground">
            One exact origin per line, including the port when needed. HTTPS is
            required except on localhost. No paths or wildcards.
          </span>
        </label>
        <label className="form-label">
          Widget title
          <input
            className="field"
            maxLength={80}
            required
            value={settings.title}
            onChange={(e) =>
              setSettings({ ...settings, title: e.target.value })
            }
          />
        </label>
        <label className="form-label">
          Welcome message
          <textarea
            className="field min-h-24 py-3"
            maxLength={500}
            required
            value={settings.welcomeMessage}
            onChange={(e) =>
              setSettings({ ...settings, welcomeMessage: e.target.value })
            }
          />
        </label>
        <div className="flex gap-4">
          <label className="form-label">
            Brand color
            <input
              aria-label="Brand color"
              type="color"
              className="h-11 w-20 cursor-pointer rounded border p-1"
              value={settings.brandColor}
              onChange={(e) =>
                setSettings({ ...settings, brandColor: e.target.value })
              }
            />
          </label>
          <label className="form-label flex-1">
            Launcher position
            <select
              className="field"
              value={settings.position}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  position: e.target.value as "left" | "right",
                })
              }
            >
              <option value="right">Bottom right</option>
              <option value="left">Bottom left</option>
            </select>
          </label>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm text-primary">
            {notice}
          </p>
        )}
        <Button disabled={pending}>
          {pending ? "Saving..." : "Save widget settings"}
        </Button>
        <div className="space-y-3 border-t pt-5">
          <h3 className="text-sm font-semibold">Add to your website</h3>
          <p className="text-xs leading-6 text-muted-foreground">
            Save your allowed origin and enable the widget, then paste this
            snippet before your website&apos;s closing body tag. Ready knowledge
            sources power the answers.
          </p>
          <textarea
            aria-label="Embed snippet"
            className="field min-h-28 py-3 font-mono text-xs"
            readOnly
            value={snippet}
          />
          <Button
            type="button"
            variant="outline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(snippet);
                setNotice("Embed snippet copied.");
              } catch {
                setError("Select and copy the embed snippet above.");
              }
            }}
          >
            Copy embed snippet
          </Button>
        </div>
      </form>
      <aside
        aria-label="Widget appearance preview"
        className="h-fit overflow-hidden rounded-2xl border bg-white shadow-sm"
      >
        <div
          className="p-5 text-white"
          style={{ backgroundColor: settings.brandColor }}
        >
          <p className="break-words font-semibold">{settings.title}</p>
          <p className="mt-1 text-xs">Your AI support assistant</p>
        </div>
        <div className="min-h-48 p-5">
          <p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
            {settings.welcomeMessage}
          </p>
        </div>
        <p className="border-t p-4 text-center text-xs text-muted-foreground">
          Appearance preview
        </p>
      </aside>
    </div>
  );
}
