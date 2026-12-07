import { getKnowledgeEnv } from "@/lib/knowledge-env";
import { IngestionError } from "@/server/rag/errors";

export interface EmbeddingProvider {
  readonly model: string;
  embed(texts: string[]): Promise<number[][]>;
}
export const EMBEDDING_DIMENSIONS = 1536;

export class OpenAIEmbeddings implements EmbeddingProvider {
  readonly model = getKnowledgeEnv().EMBEDDING_MODEL;
  async embed(texts: string[]) {
    const env = getKnowledgeEnv();
    if (!env.OPENAI_API_KEY)
      throw new IngestionError(
        "EMBEDDINGS_NOT_CONFIGURED",
        "Embeddings are not configured. Add OPENAI_API_KEY to the worker environment, restart it, and retry.",
      );
    const embeddings: number[][] = [];
    for (let offset = 0; offset < texts.length; offset += 32) {
      const input = texts.slice(offset, offset + 32);
      let response: Response;
      try {
        response = await fetch(
          `${env.OPENAI_BASE_URL.replace(/\/$/, "")}/embeddings`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${env.OPENAI_API_KEY}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: this.model,
              input,
              dimensions: EMBEDDING_DIMENSIONS,
              encoding_format: "float",
            }),
            signal: AbortSignal.timeout(30000),
          },
        );
      } catch {
        throw new IngestionError(
          "EMBEDDINGS_TIMEOUT",
          "The embedding provider could not be reached. Please retry.",
          true,
        );
      }
      if (!response.ok) {
        // Provider response bodies can contain document text or credentials; never log or persist them.
        if (response.status === 401 || response.status === 403)
          throw new IngestionError(
            "EMBEDDINGS_AUTH",
            "The embedding provider rejected its credentials. Check the worker's OpenAI configuration and retry.",
          );
        if (response.status === 429)
          throw new IngestionError(
            "EMBEDDINGS_RATE_LIMIT",
            "The embedding provider's rate or quota limit was reached. Check your OpenAI account and retry.",
            true,
          );
        throw new IngestionError(
          "EMBEDDINGS_RESPONSE",
          "The embedding provider could not process this document. Please retry.",
          response.status >= 500 || response.status === 408,
        );
      }
      let result: { data?: { index: number; embedding: number[] }[] };
      try {
        result = await response.json();
      } catch {
        throw new IngestionError(
          "EMBEDDINGS_INVALID",
          "The embedding provider returned an invalid response.",
          true,
        );
      }
      const batch = result.data?.slice().sort((a, b) => a.index - b.index);
      if (
        !batch ||
        batch.length !== input.length ||
        batch.some(
          (row, index) => row.index !== index || !validEmbedding(row.embedding),
        )
      )
        throw new IngestionError(
          "EMBEDDINGS_INVALID",
          "The embedding provider returned invalid vectors.",
          true,
        );
      embeddings.push(...batch.map((row) => row.embedding));
    }
    return embeddings;
  }
}

export function validEmbedding(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === EMBEDDING_DIMENSIONS &&
    value.every((n) => typeof n === "number" && Number.isFinite(n)) &&
    value.some((n) => n !== 0)
  );
}
