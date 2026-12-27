import { z } from "zod";
import { MAX_CHAT_HISTORY_CHARS, MAX_CHAT_HISTORY_MESSAGES, MAX_CHAT_MESSAGE_CHARS, MAX_CREATE_CHAT_MATERIAL_CHARS } from "./quiz-chat.js";
import { MAX_QUIZ_QUESTION_COUNT, MAX_SOURCE_TEXT_CHARS, MIN_QUIZ_QUESTION_COUNT, type GenerateQuizRequest } from "./schema.js";

export const MAX_QUIZ_PROMPT_CHARS = 1_000;
export const MAX_CREATE_CHAT_VERIFICATION_SUMMARY_CHARS = 600;
export const MAX_CREATE_CHAT_ATTACHMENTS = 5;
export const MAX_CREATE_CHAT_IMAGES = 3;
export const MAX_CREATE_CHAT_IMAGE_CHARS = 750_000;
export const MAX_CREATE_CHAT_FILE_NAME_CHARS = 255;
export const MIN_CHAT_LECTURE_SLIDES = 2;
export const MAX_CHAT_LECTURE_SLIDES = 12;
export const MAX_CHAT_LECTURE_TITLE_CHARS = 120;
export const MAX_CHAT_LECTURE_SLIDE_CHARS = 1_600;
const quizDifficultySchema = z.enum(["easy", "medium", "hard"]);
const quizQuestionTypeSchema = z.enum(["multiple_choice", "selection", "true_false", "short_answer"]);
const chatQuizDefaultsSchema = z.object({
  questionCount: z.number().int().min(MIN_QUIZ_QUESTION_COUNT).max(MAX_QUIZ_QUESTION_COUNT).optional(),
  difficulty: quizDifficultySchema.optional(),
  questionTypes: z.array(quizQuestionTypeSchema).min(1).max(4)
    .refine(types => new Set(types).size === types.length).optional(),
});
export type ChatQuizDefaults = z.infer<typeof chatQuizDefaultsSchema>;

export function isCreateChatImage(value: string) {
  return value.length <= MAX_CREATE_CHAT_IMAGE_CHARS && /^data:image\/(?:jpeg|png|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}

export const createChatRequestSchema = z.object({
  message: z.string().trim().max(MAX_CHAT_MESSAGE_CHARS),
  history: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().trim().min(1).max(MAX_CHAT_HISTORY_CHARS),
  })).max(MAX_CHAT_HISTORY_MESSAGES),
  materialExcerpt: z.string().max(MAX_CREATE_CHAT_MATERIAL_CHARS).optional(),
  materialText: z.string().max(MAX_SOURCE_TEXT_CHARS).optional(),
  hasImages: z.boolean().optional(),
  attachmentNames: z.array(z.string().trim().min(1).max(MAX_CREATE_CHAT_FILE_NAME_CHARS)).max(MAX_CREATE_CHAT_ATTACHMENTS).optional(),
  images: z.array(z.string().refine(isCreateChatImage)).max(MAX_CREATE_CHAT_IMAGES).optional(),
  quizDefaults: chatQuizDefaultsSchema.optional(),
  replyOnly: z.boolean().optional(),
}).refine(request => Boolean(request.message || request.materialText?.trim() || request.materialExcerpt?.trim() || request.attachmentNames?.length || request.images?.length));

const verificationSummarySchema = z.string().trim().min(1).max(MAX_CREATE_CHAT_VERIFICATION_SUMMARY_CHARS)
  .refine(summary => !/<\/?(?:think|answer-checks)>/i.test(summary)).optional().catch(undefined);

export const createChatReplySchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("reply"),
    content: z.string().trim().min(1),
    verificationSummary: verificationSummarySchema,
  }),
  z.object({
    type: z.literal("quiz"),
    prompt: z.string().trim().min(1).max(MAX_QUIZ_PROMPT_CHARS),
    questionCount: z.number().int().nullable(),
    difficulty: quizDifficultySchema.nullable(),
    questionTypes: z.array(quizQuestionTypeSchema).max(4),
  }),
  z.object({
    type: z.literal("lecture"),
    title: z.string().trim().min(1).max(MAX_CHAT_LECTURE_TITLE_CHARS),
    slides: z.array(z.object({
      title: z.string().trim().min(1).max(MAX_CHAT_LECTURE_TITLE_CHARS),
      content: z.string().trim().min(1).max(MAX_CHAT_LECTURE_SLIDE_CHARS),
    })).min(MIN_CHAT_LECTURE_SLIDES).max(MAX_CHAT_LECTURE_SLIDES),
  }),
]);

export type CreateChatRequest = z.infer<typeof createChatRequestSchema>;
export type ChatQuizPlan = Required<Pick<GenerateQuizRequest, "prompt" | "questionCount" | "difficulty" | "questionTypes">>;
export type CreateChatAnswer = Extract<z.infer<typeof createChatReplySchema>, { type: "reply" }>;
export type CreateChatLecture = Extract<z.infer<typeof createChatReplySchema>, { type: "lecture" }>;
export type CreateChatReply = CreateChatAnswer | CreateChatLecture | ({ type: "quiz" } & ChatQuizPlan);
export type CreateChatEvent =
  | { type: "delta"; content: string }
  | { type: "reset" }
  | { type: "complete"; reply: CreateChatReply }
  | { type: "error"; message: string };

export function splitCreateChatAnswer(content: string) {
  let verificationSummary: string | undefined;
  const answer = content.replace(/\\?<answer-checks\\?>([\s\S]*?)\\?<\/answer-checks\\?>/gi, (_, summary: string) => {
    verificationSummary ??= summary.trim() || undefined;
    return "\n\n";
  });
  const unclosed = /\\?<answer-checks\\?>/i.exec(answer);
  const malformed = /\\?<\/?answer-checks\\?>/i.test(answer);
  return {
    content: answer.slice(0, unclosed?.index ?? answer.length).replace(/\\?<\/answer-checks\\?>/gi, "").trim(),
    verificationSummary: verificationSummarySchema.parse(verificationSummary),
    malformed,
  };
}
