import { publicWidget } from "@/server/services/widget.service";
import { WidgetChat } from "@/components/widget/widget-chat";
export default async function WidgetPage({
  searchParams,
}: {
  searchParams: Promise<{ key?: string; parentOrigin?: string }>;
}) {
  const query = await searchParams;
  let widget;
  try {
    widget = await publicWidget(query.key ?? "", query.parentOrigin ?? "");
  } catch {}
  if (!widget) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-white p-8">
        <p role="alert" className="text-sm text-muted-foreground">
          This support widget is unavailable on this website.
        </p>
      </main>
    );
  }
  const { title, welcomeMessage, brandColor, position } = widget.settings;
  return (
    <WidgetChat
      widgetKey={widget.key}
      parentOrigin={query.parentOrigin!}
      appearance={{ title, welcomeMessage, brandColor, position }}
    />
  );
}
