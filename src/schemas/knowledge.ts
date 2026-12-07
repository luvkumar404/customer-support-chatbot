import { z } from "zod";
import type { DocumentFormat } from "@/types/knowledge";

export const formatMime: Record<DocumentFormat, string> = {
  PDF: "application/pdf",
  DOCX: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  TXT: "text/plain",
  MD: "text/markdown",
};
export function fileFormat(fileName: string): DocumentFormat | null {
  const extension = fileName.split(".").at(-1)?.toUpperCase();
  return extension && Object.hasOwn(formatMime, extension)
    ? (extension as DocumentFormat)
    : null;
}
const title = z.string().trim().min(1).max(160);
export const uploadSchema = z
  .object({
    title,
    fileName: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine(
        (value) => !/[\x00-\x1f/\\]/.test(value) && !!fileFormat(value),
        "Choose a PDF, DOCX, TXT, or MD file.",
      ),
    byteSize: z
      .number()
      .int()
      .positive()
      .max(100 * 1024 * 1024),
    checksum: z
      .string()
      .regex(
        /^[A-Za-z0-9+/]{43}=$/,
        "Provide a SHA-256 checksum for the file.",
      ),
  })
  .strict();
export const textSourceSchema = z
  .object({
    title,
    text: z
      .string()
      .trim()
      .min(1)
      .max(100000, "Pasted text is limited to 100,000 characters."),
  })
  .strict();
export const jobSchema = z
  .object({
    organizationId: z.string().min(1).max(100),
    sourceId: z.string().min(1).max(100),
    generation: z.number().int().positive(),
    action: z.enum(["ingest", "delete"]),
  })
  .strict();
