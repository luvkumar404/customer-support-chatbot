import { getChatEnv } from "@/lib/chat-env";
import { ChatRepository } from "@/server/repositories/chat.repository";
import {
  OpenAIEmbeddings,
  validEmbedding,
  type EmbeddingProvider,
} from "@/server/providers/embeddings/openai";
import type { Citation } from "@/types/chat";

export async function retrieve(
  organizationId: string,
  question: string,
  provider: EmbeddingProvider = new OpenAIEmbeddings(),
): Promise<Citation[]> {
  const env = getChatEnv();
  const [vector] = await provider.embed([question]);
  if (!validEmbedding(vector)) throw new Error("Invalid query embedding");
  const passages = await new ChatRepository(organizationId).nearest(
    vector,
    provider.model,
    env.RAG_TOP_K,
    env.RAG_SIMILARITY_THRESHOLD,
  );
  return passages.map((passage, i) => ({ ...passage, number: i + 1 }));
}
