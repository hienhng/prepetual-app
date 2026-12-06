import type OpenAI from "openai";
import { z } from "zod";

const historyKinds = ["created_quizzes", "attempts", "saved_practice", "score_summary", "monthly_scores"] as const;
const historySorts = ["newest", "oldest", "highest_score", "lowest_score"] as const;
const calendarDate = z.string().date().refine(value => !value.startsWith("0000-"));

export const learnerHistoryQuerySchema = z.object({
  kind: z.enum(historyKinds),
  search: z.string().trim().min(1).max(120).optional(),
  from: calendarDate.optional(),
  before: calendarDate.optional(),
  sort: z.enum(historySorts).optional(),
  offset: z.number().int().min(0).max(2_147_483_647).optional(),
}).strict().refine(query => !query.from || !query.before || query.from < query.before)
  .refine(query => query.kind === "attempts" || !query.sort?.endsWith("_score"));

export type LearnerHistoryQuery = z.infer<typeof learnerHistoryQuerySchema>;

type QuizDetails = { title: string; category: string | null; difficulty: string | null };
type HistoryPage<Row> = { rows: Row[]; totalMatches: number | null; nextOffset: number | null };
type ScoreSummary = { attempts: number; correct: number; total: number; accuracyPercent: number | null };

type LearnerHistoryResult =
  | { kind: "created_quizzes" } & HistoryPage<QuizDetails & { createdAt: Date }>
  | { kind: "attempts" } & HistoryPage<QuizDetails & { completedAt: Date; correct: number; total: number; seconds: number | null }>
  | { kind: "saved_practice" } & HistoryPage<QuizDetails & { savedAt: Date; answered: number; checked: number; retried: number; total: number }>
  | { kind: "score_summary"; summary: ScoreSummary }
  | { kind: "monthly_scores" } & HistoryPage<ScoreSummary & { month: string }>;

export type LearnerHistoryLookup = (query: LearnerHistoryQuery) => Promise<LearnerHistoryResult>;

export const learnerHistoryToolName = "look_up_my_quiz_history";
export const learnerHistoryTool: OpenAI.ChatCompletionFunctionTool = {
  type: "function",
  function: {
    name: learnerHistoryToolName,
    description: "Read the signed-in user's quiz history across all dates. Use for requests about created quizzes, completed attempts, saved practice, counts, scores, or score trends. Omit filters the user did not ask for.",
    parameters: {
      type: "object",
      properties: {
        kind: { type: "string", enum: [...historyKinds], description: "Use score_summary for overall accuracy and monthly_scores for a score trend. The other kinds list matching records and give the total matching count." },
        search: { type: "string", description: "Case-insensitive phrase to find in the quiz title or category. Use the shortest meaningful phrase." },
        from: { type: "string", description: "Start date, inclusive, in YYYY-MM-DD. Omit for all earlier dates." },
        before: { type: "string", description: "End date, exclusive, in YYYY-MM-DD. Omit for all later dates." },
        sort: { type: "string", enum: [...historySorts], description: "Score sorting applies only to attempts. Defaults to newest first, except monthly scores default to oldest first." },
        offset: { type: "integer", description: "Use the returned nextOffset to continue a list. Omit on the first page." },
      },
      required: ["kind"],
    },
  },
};
