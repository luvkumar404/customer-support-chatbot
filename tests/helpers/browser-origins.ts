export const appOrigin = process.env.E2E_APP_ORIGIN ?? "http://127.0.0.1:3100";
export const widgetOrigin =
  process.env.E2E_WIDGET_ORIGIN ?? "http://127.0.0.1:3200";
export const deniedWidgetOrigin =
  process.env.E2E_DENIED_ORIGIN ?? "http://localhost:3200";
