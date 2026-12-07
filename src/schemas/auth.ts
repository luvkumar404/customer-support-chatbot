import { z } from "zod";

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));
export const nameSchema = z.string().trim().min(2).max(80);
// bcrypt truncates after 72 bytes; reject rather than silently truncate Unicode passwords.
export const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(72)
  .refine(
    (value) => new TextEncoder().encode(value).length <= 72,
    "Password must be at most 72 UTF-8 bytes.",
  );

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(72),
});
export const registerSchema = z
  .object({
    name: nameSchema,
    email: emailSchema,
    password: passwordSchema,
    organizationName: z.string().trim().min(2).max(100),
  })
  .strict();
export const invitationSchema = z.object({ email: emailSchema }).strict();
export const tokenSchema = z
  .string()
  .regex(/^[a-f0-9]{64}$/, "Invalid invitation link.");
export const invitedRegisterSchema = z
  .object({ token: tokenSchema, name: nameSchema, password: passwordSchema })
  .strict();
export const acceptInvitationSchema = z.object({ token: tokenSchema }).strict();
export const settingsSchema = z
  .object({ name: z.string().trim().min(2).max(100) })
  .strict();
export const roleSchema = z
  .object({ role: z.enum(["ADMIN", "AGENT"]) })
  .strict();
export const switchOrganizationSchema = z
  .object({ organizationId: z.string().min(1).max(100) })
  .strict();
