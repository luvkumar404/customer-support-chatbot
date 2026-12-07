import { getEncoding } from "js-tiktoken";
import type { TextChunk } from "@/types/knowledge";

let tokenizer: ReturnType<typeof getEncoding> | undefined;
export const encoding = () => (tokenizer ??= getEncoding("cl100k_base"));

export function chunkText(
  text: string,
  targetTokens = 650,
  overlapTokens = 85,
): TextChunk[] {
  if (
    !Number.isInteger(targetTokens) ||
    !Number.isInteger(overlapTokens) ||
    targetTokens < 100 ||
    overlapTokens < 0 ||
    overlapTokens >= targetTokens / 2
  )
    throw new Error("Invalid chunking settings");
  const normalized = text.replace(/\r\n?/g, "\n").replace(/\x00/g, "").trim();
  if (!normalized) return [];
  const sections: { heading: string | null; body: string }[] = [];
  let heading: string | null = null;
  let lines: string[] = [];
  const flush = () => {
    if (lines.join("\n").trim() || heading)
      sections.push({ heading, body: lines.join("\n").trim() });
    lines = [];
  };
  for (const line of normalized.split("\n")) {
    if (/^#{1,6}\s+\S/.test(line) && line.length <= 200) {
      flush();
      heading = line.trim();
    } else lines.push(line);
  }
  flush();
  const chunks: TextChunk[] = [];
  const codec = encoding();
  for (const section of sections) {
    const prefix = section.heading ? `${section.heading}\n\n` : "";
    const budget = Math.max(100, targetTokens - codec.encode(prefix).length);
    const tokens = codec.encode(section.body);
    let start = 0;
    do {
      let end = Math.min(tokens.length, start + budget);
      // Token boundaries can split UTF-8 code points. Move boundaries until decoding is lossless.
      while (
        end < tokens.length &&
        end > start &&
        codec.decode(tokens.slice(start, end)).endsWith("\uFFFD")
      )
        end--;
      const content = (prefix + codec.decode(tokens.slice(start, end))).trim();
      if (content)
        chunks.push({
          content,
          tokenCount: codec.encode(content).length,
          heading: section.heading,
          position: chunks.length,
        });
      if (end >= tokens.length) break;
      let next = Math.max(start + 1, end - overlapTokens);
      while (
        next < end &&
        codec.decode(tokens.slice(next, end)).startsWith("\uFFFD")
      )
        next++;
      start = next;
    } while (start < tokens.length);
  }
  return chunks;
}
