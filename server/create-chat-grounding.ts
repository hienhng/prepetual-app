import type { CreateChatRequest } from "../shared/create-chat.js";
import { MAX_CREATE_CHAT_MATERIAL_CHARS } from "../shared/quiz-chat.js";
import type * as Rag from "./rag.js";

export type CreateChatGrounding = { mode: "retrieved"; context: string } | { mode: "excerpt" };

type RagDependencies = Pick<typeof Rag, "indexRagSource" | "retrieveRagContext">;

export async function prepareCreateChatGrounding(
  userId: string,
  { message, history, materialText }: CreateChatRequest,
  deps: RagDependencies,
): Promise<CreateChatGrounding | undefined> {
  // Material that fits in the prompt is already available in full.
  if (!message.trim() || !materialText || materialText.length <= MAX_CREATE_CHAT_MATERIAL_CHARS) return undefined;

  const previousTurns = history.slice(-2).map(({ role, content }) => `${role}: ${content.slice(0, 500)}`);
  const queries = [message];
  if (previousTurns.length) queries.push(`${previousTurns.join("\n")}\nFollow-up question: ${message}`);

  const signal = AbortSignal.timeout(25_000);
  try {
    const { sourceId } = await deps.indexRagSource({ userId, text: materialText, reuseExisting: true, signal });
    const { context } = await deps.retrieveRagContext({
      sourceId,
      ownerUserId: userId,
      queries,
      maxChunks: 6,
      maxChars: MAX_CREATE_CHAT_MATERIAL_CHARS,
      signal,
    });
    return { mode: "retrieved", context };
  } catch (error) {
    console.warn("Create chat source retrieval failed:", signal.aborted ? "Timeout" : error instanceof Error ? error.name : "Unknown error");
    return { mode: "excerpt" };
  }
}
