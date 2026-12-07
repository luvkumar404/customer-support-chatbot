import type { EmbeddingProvider } from "@/server/providers/embeddings/openai";
import { getKnowledgeEnv } from "@/lib/knowledge-env";
import { chunkText } from "@/server/rag/chunking";
import { IngestionError } from "@/server/rag/errors";

export async function embedDocument(text: string, provider: EmbeddingProvider) {
  const chunks = chunkText(text);
  if (!chunks.length)
    throw new IngestionError(
      "NO_TEXT",
      "No readable text was found in this document.",
    );
  if (chunks.length > getKnowledgeEnv().MAX_SOURCE_CHUNKS)
    throw new IngestionError(
      "CHUNK_LIMIT",
      "This document produces too many chunks. Split it into smaller documents.",
    );
  return {
    chunks,
    embeddings: await provider.embed(chunks.map((chunk) => chunk.content)),
    model: provider.model,
  };
}
