export type ProviderName = "openai" | "gemini";
export type Citation = {
  number: number;
  sourceId: string;
  chunkId: string;
  title: string;
  content: string;
  similarity: number;
};
export type ChatEvent =
  | { type: "meta"; conversationId: string; sources: Citation[] }
  | { type: "delta"; text: string }
  | {
      type: "done";
      messageId: string;
      provider: string;
      sources: Citation[];
      handoffSuggested: boolean;
    }
  | { type: "error"; error: string };
export type ChatMessage = {
  id: string;
  role: string;
  content: string;
  sources: Citation[];
};
