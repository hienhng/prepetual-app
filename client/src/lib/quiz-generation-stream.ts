import type { GenerateQuizRequest, Quiz } from "@shared/schema";
import { apiRequest } from "./queryClient";

export type PausedGeneration = { id: string; generated: number; requested: number };
type GenerationProgress = { type: "progress"; step: string; progress: number; message: string };
type GenerationResult =
  | { type: "complete"; quiz: Omit<Quiz, "createdAt"> & { createdAt: string } }
  | { type: "paused"; draft: PausedGeneration };
type GenerationEvent = GenerationProgress | GenerationResult | { type: "error"; message?: string };

export class QuizGenerationInterrupted extends Error {}

export async function resumeQuizGeneration(id: string): Promise<GenerationResult> {
  const response = await apiRequest("POST", `/api/quiz-generation-drafts/${encodeURIComponent(id)}/resume`);
  const result: GenerationResult = await response.json();
  if (result?.type !== "complete" && result?.type !== "paused") {
    throw new Error("Quiz generation stopped before completion.");
  }
  return result;
}

export async function generateQuizStream(
  body: GenerateQuizRequest,
  onProgress: (progress: GenerationProgress) => void,
): Promise<GenerationResult> {
  const response = await apiRequest("POST", "/api/generate-quiz-stream", body).catch(error => {
    if (error instanceof TypeError) throw new QuizGenerationInterrupted("Lost connection during quiz generation.");
    throw error;
  });
  const reader = response.body?.getReader();
  if (!reader) throw new QuizGenerationInterrupted("Failed to read quiz generation progress.");
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read().catch(() => {
        throw new QuizGenerationInterrupted("Lost connection during quiz generation.");
      });
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = done ? "" : lines.pop() || "";

      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        let event: GenerationEvent;
        try {
          event = JSON.parse(line.slice(6));
        } catch {
          continue;
        }
        if (event?.type === "progress") onProgress(event);
        if (event?.type === "error") throw new Error(event.message || "Quiz generation failed.");
        if (event?.type === "complete" || event?.type === "paused") return event;
      }

      if (done) throw new QuizGenerationInterrupted("Quiz generation stopped before completion.");
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}
