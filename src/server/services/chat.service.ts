import type { ModelMessage } from "ai";
import { authorize } from "@/lib/authorization";
import { getChatEnv } from "@/lib/chat-env";
import { logger } from "@/lib/logger";
import { chatSchema, chatSettingsSchema } from "@/schemas/chat";
import {
  ChatRepository,
  type ChatIdentity,
} from "@/server/repositories/chat.repository";
import { retrieve } from "@/server/rag/retrieval";
import { buildPrompt, generateAnswer } from "@/server/rag/generation";
import { configuredProviders } from "@/server/providers/llm";
import type { Actor } from "@/types/auth";
import type { ChatEvent, Citation } from "@/types/chat";

const unknownAnswer =
  "I don't know based on the available knowledge. Please contact a human support agent for help.";
function repository(actor: Actor) {
  authorize(actor, "chat:test", { organizationId: actor.organizationId });
  return new ChatRepository(actor.organizationId);
}
export async function getChatSettings(actor: Actor) {
  return readProviderSettings(await repository(actor).settings());
}
function readProviderSettings(
  settings: Awaited<ReturnType<ChatRepository["settings"]>>,
) {
  const saved = chatSettingsSchema.safeParse(
    settings && typeof settings === "object" && !Array.isArray(settings)
      ? settings.chat
      : undefined,
  );
  return saved.success
    ? saved.data
    : { providerOrder: getChatEnv().CHAT_PROVIDER_ORDER };
}
export async function saveChatSettings(actor: Actor, input: unknown) {
  const repo = repository(actor);
  const settings = chatSettingsSchema.parse(input);
  await repo.updateSettings(settings.providerOrder);
  return settings;
}
export async function listChats(actor: Actor) {
  return repository(actor).list(actor.userId);
}
export async function getChat(actor: Actor, id: string) {
  return repository(actor).history(id, actor.userId);
}

export async function prepareChat(
  actor: Actor,
  input: unknown,
  signal: AbortSignal,
): Promise<AsyncGenerator<ChatEvent>> {
  const repo = repository(actor);
  return prepareConversation(repo, actor.userId, input, signal);
}

// Internal entry point shared by authenticated admin and validated widget sessions.
export async function prepareConversation(
  repo: ChatRepository,
  identity: ChatIdentity,
  input: unknown,
  signal: AbortSignal,
): Promise<AsyncGenerator<ChatEvent>> {
  const { question, conversationId } = chatSchema.parse(input);
  const settings = readProviderSettings(await repo.settings());
  signal.throwIfAborted();
  const turn = await repo.begin(identity, conversationId);
  const startedAt = Date.now();
  let sources: Citation[];
  try {
    const previous = turn.history.filter((m) => m.role === "CUSTOMER").at(-1);
    sources = await retrieve(
      repo.organizationId,
      previous
        ? `${previous.content}\nFollow-up question: ${question}`
        : question,
    );
    signal.throwIfAborted();
  } catch (error) {
    await repo.release(turn);
    throw error;
  }
  return (async function* (): AsyncGenerator<ChatEvent> {
    try {
      yield { type: "meta", conversationId: turn.id, sources };
      let answer = "";
      let provider = "none";
      let model = "knowledge-threshold";
      let tokensIn: number | undefined;
      let tokensOut: number | undefined;
      if (!sources.length) {
        answer = unknownAnswer;
        yield { type: "delta", text: answer };
      } else {
        const messages: ModelMessage[] = turn.history.map((m) => ({
          role: m.role === "CUSTOMER" ? "user" : "assistant",
          content: m.content,
        }));
        messages.push({ role: "user", content: question });
        for await (const part of generateAnswer(
          configuredProviders(settings.providerOrder),
          buildPrompt(sources),
          messages,
          signal,
        )) {
          provider = part.provider;
          model = part.model;
          if (part.type === "text") {
            answer += part.text;
            if (answer.length > 30000) throw new Error("Answer size limit");
            yield { type: "delta", text: part.text };
          } else {
            tokensIn = part.tokensIn;
            tokensOut = part.tokensOut;
          }
        }
      }
      signal.throwIfAborted();
      const references = new Set(
        [...answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1])),
      );
      const cited = sources.filter((source) => references.has(source.number));
      const message = await repo.finish(turn, {
        question,
        answer,
        sources: cited,
        provider,
        model,
        tokensIn,
        tokensOut,
        latencyMs: Date.now() - startedAt,
      });
      yield {
        type: "done",
        messageId: message.id,
        provider,
        sources: cited,
        handoffSuggested: !sources.length || !cited.length,
      };
    } catch {
      logger.warn(
        {
          organizationId: repo.organizationId,
          conversationId: turn.id,
          code: signal.aborted ? "CHAT_ABORTED" : "CHAT_FAILED",
        },
        "Chat answer did not complete",
      );
      if (!signal.aborted)
        yield {
          type: "error",
          error: "The answer could not be completed. Please retry.",
        };
    } finally {
      await repo.release(turn);
    }
  })();
}
