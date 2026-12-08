import { z } from "zod";

export const originSchema = z
  .string()
  .max(300)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        url.origin === value &&
        /^(?:[a-z0-9.-]+|\[[a-f0-9:]+\])$/i.test(url.hostname) &&
        !url.username &&
        !url.password &&
        (url.protocol === "https:" ||
          (url.protocol === "http:" &&
            ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
      );
    } catch {
      return false;
    }
  }, "Use an exact HTTPS origin, or HTTP on localhost, without a path or trailing slash.");
export const widgetKeySchema = z.string().uuid();
export const widgetSettingsSchema = z
  .object({
    enabled: z.boolean(),
    allowedOrigins: z
      .array(originSchema)
      .max(30)
      .refine((v) => new Set(v).size === v.length, "Remove duplicate origins."),
    title: z.string().trim().min(1).max(80),
    welcomeMessage: z.string().trim().min(1).max(500),
    brandColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, "Use a six-digit hex color."),
    position: z.enum(["left", "right"]),
  })
  .strict()
  .refine((v) => !v.enabled || v.allowedOrigins.length > 0, {
    path: ["allowedOrigins"],
    message: "Add an allowed website origin before enabling the widget.",
  });
export const defaultWidgetSettings: WidgetSettings = {
  enabled: false,
  allowedOrigins: [],
  title: "Support",
  welcomeMessage: "Hi! How can we help you today?",
  brandColor: "#235b49",
  position: "right",
};
export type WidgetSettings = z.infer<typeof widgetSettingsSchema>;
export const widgetSessionSchema = z
  .object({
    key: widgetKeySchema,
    parentOrigin: originSchema,
    token: z.string().max(3000).optional(),
  })
  .strict();
export const widgetClaimsSchema = z
  .object({
    version: z.literal(1),
    customerId: z.string().min(1).max(100),
    organizationId: z.string().min(1).max(100),
    key: widgetKeySchema,
    origin: originSchema,
    expiresAt: z.number().int().positive(),
  })
  .strict();
export type WidgetClaims = z.infer<typeof widgetClaimsSchema>;
