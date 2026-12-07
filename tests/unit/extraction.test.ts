import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { extractText } from "@/server/rag/extraction";
import { samplePdf, sampleDocx } from "../helpers/documents";

describe("document extraction", () => {
  it("extracts selectable text from a real PDF", async () => {
    expect(await extractText(samplePdf(), "PDF")).toContain(
      "Returns are accepted within 30 days",
    );
  }, 15000);
  it("extracts text from a DOCX archive", async () => {
    expect(await extractText(sampleDocx(), "DOCX")).toContain(
      "Monday to Friday",
    );
  });
  it.each(["TXT", "MD"] as const)("reads UTF-8 %s text", async (format) => {
    expect(
      await extractText(Buffer.from("# Guide\n\n客户支持"), format),
    ).toContain("客户支持");
  });
  it("rejects fake PDF, invalid UTF-8, binary text, and empty scanned PDFs", async () => {
    await expect(
      extractText(Buffer.from("fake pdf"), "PDF"),
    ).rejects.toMatchObject({ code: "INVALID_PDF" });
    await expect(
      extractText(Buffer.from([0xff, 0xfe, 0x00]), "TXT"),
    ).rejects.toMatchObject({ code: "INVALID_TEXT" });
    await expect(
      extractText(Buffer.from("text\x00binary"), "TXT"),
    ).rejects.toMatchObject({ code: "INVALID_TEXT" });
    await expect(extractText(samplePdf(""), "PDF")).rejects.toMatchObject({
      code: "NO_TEXT",
    });
  });
  it("rejects archives that are not DOCX or expand too much", async () => {
    await expect(
      extractText(
        Buffer.from(zipSync({ "readme.txt": strToU8("not a document") })),
        "DOCX",
      ),
    ).rejects.toMatchObject({ code: "INVALID_DOCX" });
    const bomb = Buffer.from(
      zipSync({ "word/document.xml": new Uint8Array(51 * 1024 * 1024) }),
    );
    await expect(extractText(bomb, "DOCX")).rejects.toMatchObject({
      code: "DOCX_LIMIT",
    });
  });
});
