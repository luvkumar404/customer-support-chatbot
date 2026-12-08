import { APICallError, streamText, type ModelMessage } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { getChatEnv } from "@/lib/chat-env";
import type { ProviderName } from "@/types/chat";

export type GenerationPart =
  | { type: "text"; text: string }
  | { type: "finish"; tokensIn?: number; tokensOut?: number };
export interface LLMProvider {
  name: ProviderName;
  model: string;
  stream(
    system: string,
    messages: ModelMessage[],
    signal: AbortSignal,
  ): AsyncIterable<GenerationPart>;
}
export class ProviderUnavailable extends Error {}
export function retryableProviderError(error: unknown): boolean {
  if (error instanceof ProviderUnavailable) return true;
  if (APICallError.isInstance(error))
    return (
      error.statusCode === 408 ||
      error.statusCode === 429 ||
      (error.statusCode !== undefined && error.statusCode >= 500) ||
      error.isRetryable
    );
  return (
    error instanceof Error &&
    ["AbortError", "TimeoutError", "TypeError"].includes(error.name)
  );
}
export function configuredProviders(order: ProviderName[]): LLMProvider[] {
  const env = getChatEnv();
  return order.map((name) => ({
    name,
    model: name === "openai" ? env.OPENAI_CHAT_MODEL : env.GEMINI_CHAT_MODEL,
    async *stream(system, messages, signal) {
      const apiKey =
        name === "openai"
          ? env.OPENAI_API_KEY
          : env.GOOGLE_GENERATIVE_AI_API_KEY;
      if (!apiKey) throw new ProviderUnavailable("Provider is not configured");
      const model =
        name === "openai"
          ? createOpenAI({ apiKey, baseURL: env.OPENAI_BASE_URL }).chat(
              env.OPENAI_CHAT_MODEL,
            )
          : createGoogleGenerativeAI({
              apiKey,
              baseURL: env.GOOGLE_GENERATIVE_AI_BASE_URL,
            })(env.GEMINI_CHAT_MODEL);
      const result = streamText({
        model,
        system,
        messages,
        abortSignal: signal,
        maxOutputTokens: env.CHAT_MAX_OUTPUT_TOKENS,
        maxRetries: 0,
        onError: () => {},
      });
      for await (const part of result.fullStream) {
        if (part.type === "error") throw part.error;
        if (part.type === "abort")
          throw new DOMException("Aborted", "AbortError");
        if (part.type === "text-delta" && part.text)
          yield { type: "text", text: part.text };
        if (part.type === "finish") {
          if (
            part.finishReason === "error" ||
            part.finishReason === "content-filter"
          )
            throw new ProviderUnavailable(
              "Provider did not complete the answer",
            );
          yield {
            type: "finish",
            tokensIn: part.totalUsage.inputTokens,
            tokensOut: part.totalUsage.outputTokens,
          };
        }
      }
    },
  }));
}
