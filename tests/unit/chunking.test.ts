import { describe, expect, it } from "vitest";
import { chunkText, encoding } from "@/server/rag/chunking";

describe("document chunking", () => {
  it("keeps long documents within the token budget with roughly 13% overlap", () => {
    const text = Array.from({ length: 1800 }, (_, i) => `support${i}`).join(
      " ",
    );
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks)
      expect(chunk.tokenCount).toBeLessThanOrEqual(652);
    const a = encoding().encode(chunks[0].content);
    const b = encoding().encode(chunks[1].content);
    expect(encoding().decode(a.slice(-80))).toBe(
      encoding().decode(b.slice(5, 85)),
    );
    expect(chunks.map((chunk) => chunk.position)).toEqual(
      chunks.map((_, index) => index),
    );
  });
  it("preserves headings as context in subsequent chunks", () => {
    const chunks = chunkText(
      `# Refunds\n\n${"Refunds take five working days. ".repeat(500)}\n\n## Shipping\n\nDelivery takes two days.`,
    );
    const refunds = chunks.filter((chunk) => chunk.heading === "# Refunds");
    expect(refunds.length).toBeGreaterThan(1);
    expect(
      refunds.every((chunk) => chunk.content.startsWith("# Refunds")),
    ).toBe(true);
    expect(chunks.at(-1)!.content).toContain("## Shipping");
  });
  it("does not corrupt multilingual text at token boundaries", () => {
    const text = "客户支持 🔑 नमस्ते مرحبا ".repeat(500);
    const chunks = chunkText(text);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => !chunk.content.includes("\uFFFD"))).toBe(
      true,
    );
  });
  it("handles empty and short documents without padding", () => {
    expect(chunkText(" \n\t")).toEqual([]);
    expect(chunkText("A short policy.")).toMatchObject([
      { content: "A short policy.", position: 0 },
    ]);
  });
  it("rejects invalid overlap and normalizes line endings", () => {
    expect(() => chunkText("text", 100, 80)).toThrow();
    expect(chunkText("# Heading\r\nBody")[0].content).not.toContain("\r");
  });
});
