import { fromBuffer } from "yauzl";
import type { DocumentFormat } from "@/types/knowledge";
import { IngestionError } from "@/server/rag/errors";

export async function extractText(buffer: Buffer, format: DocumentFormat) {
  let text: string;
  try {
    if (format === "PDF") {
      if (!buffer.subarray(0, 1024).includes(Buffer.from("%PDF-")))
        throw new IngestionError(
          "INVALID_PDF",
          "This file is not a valid PDF.",
        );
      const { PDFParse } = await import("pdf-parse");
      const parser = new PDFParse({
        data: new Uint8Array(buffer),
        isEvalSupported: false,
        useSystemFonts: false,
        verbosity: 0,
      });
      try {
        const info = await parser.getInfo();
        if (info.total > 500)
          throw new IngestionError(
            "PDF_PAGE_LIMIT",
            "PDFs are limited to 500 pages. Split this document and upload it again.",
          );
        text = (await parser.getText()).pages
          .map((page) => page.text)
          .join("\n\n");
      } finally {
        await parser.destroy();
      }
    } else if (format === "DOCX") {
      await validateDocxArchive(buffer);
      const mammoth = await import("mammoth");
      text = (await mammoth.extractRawText({ buffer })).value;
    } else {
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
      } catch {
        throw new IngestionError(
          "INVALID_TEXT",
          "Save this text document as UTF-8 and upload it again.",
        );
      }
      if (text.includes("\x00"))
        throw new IngestionError(
          "INVALID_TEXT",
          "This file appears to contain binary data rather than text.",
        );
    }
  } catch (error) {
    if (error instanceof IngestionError) throw error;
    throw new IngestionError(
      "EXTRACTION_FAILED",
      "Text could not be read. Check that the document is valid and not password-protected.",
    );
  }
  text = text.replace(/\x00/g, "").trim();
  if (!text)
    throw new IngestionError(
      "NO_TEXT",
      "No readable text was found. Scanned PDFs need OCR before uploading.",
    );
  if (text.length > 4_000_000)
    throw new IngestionError(
      "EXTRACTED_TEXT_LIMIT",
      "This document contains too much text. Split it into smaller documents.",
    );
  return text;
}

function validateDocxArchive(buffer: Buffer) {
  return new Promise<void>((resolve, reject) => {
    fromBuffer(
      buffer,
      { lazyEntries: true, validateEntrySizes: true },
      (error, zip) => {
        if (error || !zip)
          return reject(
            new IngestionError(
              "INVALID_DOCX",
              "This file is not a valid DOCX document.",
            ),
          );
        let total = 0;
        let inflated = 0;
        let count = 0;
        let hasDocument = false;
        let settled = false;
        const fail = () => {
          if (!settled) {
            settled = true;
            zip.close();
            reject(
              new IngestionError(
                "DOCX_LIMIT",
                "The DOCX archive is invalid or expands beyond the document limit.",
              ),
            );
          }
        };
        zip.on("error", fail);
        zip.on("entry", (entry) => {
          total += entry.uncompressedSize;
          count++;
          if (
            total > 50 * 1024 * 1024 ||
            count > 2000 ||
            entry.generalPurposeBitFlag & 1
          )
            return fail();
          if (entry.fileName === "word/document.xml") hasDocument = true;
          if (entry.fileName.endsWith("/")) {
            zip.readEntry();
            return;
          }
          zip.openReadStream(entry, (error, stream) => {
            if (error || !stream) return fail();
            let actual = 0;
            stream.on("data", (chunk) => {
              actual += chunk.length;
              inflated += chunk.length;
              if (
                actual > entry.uncompressedSize ||
                inflated > 50 * 1024 * 1024
              ) {
                stream.destroy();
                fail();
              }
            });
            stream.on("error", fail);
            stream.on("end", () => {
              if (!settled) zip.readEntry();
            });
          });
        });
        zip.on("end", () => {
          if (!settled) {
            settled = true;
            if (hasDocument) resolve();
            else
              reject(
                new IngestionError(
                  "INVALID_DOCX",
                  "This archive is not a DOCX document.",
                ),
              );
          }
        });
        zip.readEntry();
      },
    );
  });
}
