import { eq, asc, desc, and, or, gt, inArray, count, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "./db.js";
import { serializeFeedback, type FeedbackEvidence } from "./verified-feedback.js";
import { revisionDayNumber, selectRevisionQuestions } from "./daily-revision.js";
import type { DailyRevision } from "../shared/daily-revision.js";
import type { QuizProgressDetail, QuizProgressSummary } from "../shared/quiz-progress.js";
import type { LearnerActivity, LearnerPreferenceRecord } from "./learner-context.js";
import type { LearnerHistoryLookup, LearnerHistoryQuery } from "./learner-history.js";
import { 
  users, 
  quizzes, 
  quizResults,
  quizComments,
  quizVotes,
  quizProgress,
  bugReports,
  verificationTokens,
  folders,
  ragSources,
  type User, 
  type UpsertUser, 
  type Quiz, 
  type QuizResult,
  type QuizComment,
  type QuizVote,
  type QuizProgress,
  type InsertQuiz,
  type InsertQuizResult,
  type InsertComment,
  type InsertVote,
  type InsertQuizProgress,
  type InsertFolder,
  type Folder,
  type Question,
  type GeneratedLecture,
  type VerificationToken,
  type BugReport,
  type InsertBugReport
} from "../shared/schema.js";

export type PublicQuizSummary = Pick<
  Quiz,
  "id" | "userId" | "title" | "difficulty" | "category" | "generationMode" | "isPublic" | "createdAt"
> & {
  questionCount: number;
  topicCount: number;
  isCurated: boolean;
  author?: {
    username: string | null;
    profileImageUrl: string | null;
  };
};

const learnerQuizFields = {
  title: sql<string>`left(${quizzes.title}, 120)`,
  category: sql<string | null>`left(${quizzes.category}, 50)`,
  difficulty: sql<string | null>`left(${quizzes.difficulty}, 20)`,
};
const learnerPracticeCounts = {
  answered: sql<number>`(SELECT count(*)::integer FROM jsonb_array_elements(${quizzes.questions}) AS items(question)
    WHERE nullif(btrim(${quizProgress.answers}->>(question->>'id')), '') IS NOT NULL)`,
  checked: sql<number>`(SELECT count(*)::integer FROM jsonb_array_elements(${quizzes.questions}) AS items(question)
    WHERE ${quizProgress.checkedQuestions} ? (question->>'id'))`,
  retried: sql<number>`(SELECT count(*)::integer FROM jsonb_array_elements(${quizzes.questions}) AS items(question)
    WHERE nullif(btrim(${quizProgress.retryAnswers}->>(question->>'id')), '') IS NOT NULL)`,
  total: sql<number>`jsonb_array_length(${quizzes.questions})`,
};

const learnerHistoryPageSize = 15;
const learnerHistoryTotal = sql<number>`count(*) OVER ()`.mapWith(Number);

function learnerHistoryFilters(date: AnyPgColumn, { from, before, search }: LearnerHistoryQuery) {
  return and(
    from ? sql`${date} >= ${from}::date` : undefined,
    before ? sql`${date} < ${before}::date` : undefined,
    search ? sql`(strpos(lower(${quizzes.title}), lower(${search})) > 0
      OR strpos(lower(${quizzes.category}), lower(${search})) > 0)` : undefined,
  );
}

function learnerHistoryPage<Row extends { totalMatches: number }>(matches: Row[], offset: number) {
  const totalMatches = matches[0]?.totalMatches ?? (offset === 0 ? 0 : null);
  const rows = matches.map(({ totalMatches: _, ...row }) => row);
  const nextOffset = totalMatches !== null && offset + rows.length < totalMatches ? offset + rows.length : null;
  return { rows, totalMatches, nextOffset };
}

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getLearnerPreferences(userId: string): Promise<LearnerPreferenceRecord | undefined>;
  getLearnerActivity(userId: string, quizId?: string): Promise<LearnerActivity>;
  getLearnerHistory(userId: string, query: LearnerHistoryQuery): ReturnType<LearnerHistoryLookup>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getUserByGoogleId(googleId: string): Promise<User | undefined>;
  upsertUser(user: UpsertUser): Promise<User>;
  createUser(user: Omit<UpsertUser, "id">): Promise<User>;
  updateUser(id: string, updates: Partial<UpsertUser>): Promise<User | undefined>;
  createVerificationToken(userId: string, token: string, type: string, expiresAt: Date): Promise<VerificationToken>;
  getVerificationToken(token: string): Promise<VerificationToken | undefined>;
  getVerificationTokenByUserId(userId: string, token: string, type: string): Promise<VerificationToken | undefined>;
  deleteVerificationToken(token: string): Promise<void>;
  deleteUserVerificationTokens(userId: string, type: string): Promise<void>;
  verifyUserEmail(userId: string): Promise<void>;
  saveQuiz(quiz: InsertQuiz & { id?: string }): Promise<Quiz>;
  getQuiz(id: string): Promise<Quiz | undefined>;
  getAllQuizzes(): Promise<Quiz[]>;
  getQuizzesByUserId(userId: string): Promise<Quiz[]>;
  getQuizzesByUserIdLight(userId: string, limit?: number): Promise<(Omit<Quiz, "questions" | "sourceText" | "sourceImages" | "lecture"> & { questionCount: number })[]>;
  getDailyRevision(userId: string, date: string): Promise<DailyRevision | null>;
  getPublicQuizzes(): Promise<PublicQuizSummary[]>;
  updateQuiz(id: string, updates: Partial<InsertQuiz & Pick<Quiz, "isLinkShared">>): Promise<Quiz | undefined>;
  updateVerifiedQuestion(quizId: string, original: Question, verified: Question, evidence: FeedbackEvidence): Promise<Quiz | undefined>;
  deleteQuiz(id: string): Promise<boolean>;
  saveQuizResult(result: InsertQuizResult): Promise<QuizResult>;
  getQuizResult(quizId: string): Promise<QuizResult | undefined>;
  getQuizResultsByQuizId(quizId: string): Promise<QuizResult[]>;
  getQuizResultById(resultId: string): Promise<QuizResult | undefined>;
  getAttemptCountsByQuizIds(quizIds: string[], userId?: string): Promise<Map<string, number>>;
  batchUpdateQuizFolder(userId: string, toAdd: string[], toRemove: string[], folderId: string): Promise<void>;
  getUserAverageAccuracy(userId: string): Promise<{ averageAccuracy: number; totalAttempts: number }>;
  getUserResultHistory(userId: string): Promise<{ id: string; date: string; accuracy: number; quizTitle: string; correctAnswers: number; totalQuestions: number; category: string; quizId: string }[]>;
  // Comments
  addComment(comment: InsertComment): Promise<QuizComment>;
  getCommentsByQuizId(quizId: string): Promise<(QuizComment & { author: { username: string | null; profileImageUrl: string | null } })[]>;
  deleteComment(commentId: string, userId: string): Promise<boolean>;
  // Votes
  upsertVote(quizId: string, userId: string, voteType: number): Promise<QuizVote>;
  removeVote(quizId: string, userId: string): Promise<boolean>;
  getVotesByQuizId(quizId: string): Promise<{ upvotes: number; downvotes: number; userVote?: number }>;
  getUserVote(quizId: string, userId: string): Promise<number | null>;
  // Recommendations
  getUserRecommendationData(userId: string): Promise<{
    hasData: boolean;
    userCategories: string[];
    weakCategories: string[];
    recentQuizIds: string[];
  }>;
  // Quiz Progress (saved in-progress quizzes)
  getQuizProgressByUserId(userId: string): Promise<(QuizProgress & { quiz: Quiz })[]>;
  getQuizProgressSummaries(userId: string): Promise<QuizProgressSummary[]>;
  getQuizProgressDetail(userId: string, quizId: string): Promise<QuizProgressDetail | undefined>;
  saveQuizProgress(progress: InsertQuizProgress): Promise<QuizProgress & { quiz: Quiz }>;
  deleteQuizProgress(userId: string, quizId: string): Promise<boolean>;
  // Bug Reports
  saveBugReport(report: InsertBugReport): Promise<BugReport>;
  // Folders
  createFolder(folder: InsertFolder): Promise<Folder>;
  getFoldersByUserId(userId: string): Promise<Folder[]>;
  updateFolder(id: string, userId: string, name: string): Promise<Folder | undefined>;
  deleteFolder(id: string, userId: string): Promise<boolean>;
  toggleFolderPin(id: string, userId: string): Promise<Folder | undefined>;
}

export class DatabaseStorage implements IStorage {
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getLearnerPreferences(userId: string): Promise<LearnerPreferenceRecord | undefined> {
    const [profile] = await db.select({
      onboardingCompleted: users.onboardingCompleted,
      persona: users.persona,
      subjectInclination: users.subjectInclination,
      feedbackStyle: users.feedbackStyle,
      aiPartnership: users.aiPartnership,
    }).from(users).where(eq(users.id, userId));
    return profile;
  }

  async getLearnerActivity(userId: string, quizId?: string): Promise<LearnerActivity> {
    const canRead = or(eq(quizzes.userId, userId), eq(quizzes.isPublic, 1), eq(quizzes.isLinkShared, true));
    const attemptOrder = [desc(quizResults.completedAt), quizResults.id];
    const progressOrder = [desc(quizProgress.savedAt), quizProgress.id];
    if (quizId) {
      attemptOrder.unshift(desc(eq(quizResults.quizId, quizId)));
      progressOrder.unshift(desc(eq(quizProgress.quizId, quizId)));
    }
    const [attempts, savedPractice, createdQuizzes] = await Promise.all([
      db.select({
        ...learnerQuizFields,
        quizId: quizResults.quizId,
        completedAt: quizResults.completedAt,
        correctAnswers: quizResults.correctAnswers,
        totalQuestions: quizResults.totalQuestions,
        timeTaken: quizResults.timeTaken,
        missedQuestions: sql<LearnerActivity["attempts"][number]["missedQuestions"]>`coalesce((
          SELECT jsonb_agg(jsonb_build_object('id', id, 'stem', stem) ORDER BY ordinal)
          FROM (
            SELECT question->>'id' AS id, left(question->>'question', 180) AS stem, ordinal
            FROM jsonb_array_elements(${quizzes.questions}) WITH ORDINALITY AS items(question, ordinal)
            WHERE ${quizResults.wrongQuestionIds} ? (question->>'id')
              AND nullif(question->>'question', '') IS NOT NULL
            ORDER BY ordinal LIMIT 8
          ) missed
        ), '[]'::jsonb)`,
      }).from(quizResults).innerJoin(quizzes, eq(quizResults.quizId, quizzes.id))
        .where(and(eq(quizResults.userId, userId), canRead, gt(quizResults.totalQuestions, 0)))
        .orderBy(...attemptOrder).limit(12),
      db.select({
        ...learnerQuizFields,
        savedAt: quizProgress.savedAt,
        answered: learnerPracticeCounts.answered,
        checked: learnerPracticeCounts.checked,
        retried: learnerPracticeCounts.retried,
        totalQuestions: learnerPracticeCounts.total,
      }).from(quizProgress).innerJoin(quizzes, eq(quizProgress.quizId, quizzes.id))
        .where(and(eq(quizProgress.userId, userId), canRead))
        .orderBy(...progressOrder).limit(4),
      db.select(learnerQuizFields).from(quizzes).where(eq(quizzes.userId, userId))
        .orderBy(desc(quizzes.createdAt), quizzes.id).limit(5),
    ]);
    return { attempts, savedPractice, createdQuizzes };
  }

  async getLearnerHistory(userId: string, query: LearnerHistoryQuery): ReturnType<LearnerHistoryLookup> {
    const { kind, sort, offset = 0 } = query;
    const dateOrder = sort === "oldest" ? asc : desc;
    const listFields = { ...learnerQuizFields, totalMatches: learnerHistoryTotal };
    const owner = eq(quizzes.userId, userId);
    const canRead = or(owner, eq(quizzes.isPublic, 1), eq(quizzes.isLinkShared, true));

    if (kind === "created_quizzes") {
      const quizzesCreated = await db.select({ ...listFields, createdAt: quizzes.createdAt }).from(quizzes)
        .where(and(owner, learnerHistoryFilters(quizzes.createdAt, query)))
        .orderBy(dateOrder(quizzes.createdAt), quizzes.id).limit(learnerHistoryPageSize).offset(offset);
      return { kind, ...learnerHistoryPage(quizzesCreated, offset) };
    }

    if (kind === "saved_practice") {
      const practice = await db.select({ ...listFields, savedAt: quizProgress.savedAt, ...learnerPracticeCounts })
        .from(quizProgress).innerJoin(quizzes, eq(quizProgress.quizId, quizzes.id))
        .where(and(eq(quizProgress.userId, userId), canRead, learnerHistoryFilters(quizProgress.savedAt, query)))
        .orderBy(dateOrder(quizProgress.savedAt), quizProgress.id).limit(learnerHistoryPageSize).offset(offset);
      return { kind, ...learnerHistoryPage(practice, offset) };
    }

    const attemptFilters = and(eq(quizResults.userId, userId), canRead, gt(quizResults.totalQuestions, 0),
      learnerHistoryFilters(quizResults.completedAt, query));
    if (kind === "attempts") {
      const score = sql`${quizResults.correctAnswers}::numeric / nullif(${quizResults.totalQuestions}, 0)`;
      const order = [dateOrder(quizResults.completedAt), quizResults.id];
      if (sort === "highest_score") order.unshift(desc(score));
      if (sort === "lowest_score") order.unshift(asc(score));
      const attempts = await db.select({ ...listFields, completedAt: quizResults.completedAt,
        correct: quizResults.correctAnswers, total: quizResults.totalQuestions, seconds: quizResults.timeTaken })
        .from(quizResults).innerJoin(quizzes, eq(quizResults.quizId, quizzes.id)).where(attemptFilters)
        .orderBy(...order).limit(learnerHistoryPageSize).offset(offset);
      return { kind, ...learnerHistoryPage(attempts, offset) };
    }

    const scoreSummary = {
      attempts: count(),
      correct: sql<number>`coalesce(sum(${quizResults.correctAnswers}), 0)`.mapWith(Number),
      total: sql<number>`coalesce(sum(${quizResults.totalQuestions}), 0)`.mapWith(Number),
      accuracyPercent: sql<number | null>`round(100.0 * sum(${quizResults.correctAnswers}) / nullif(sum(${quizResults.totalQuestions}), 0), 1)`.mapWith(Number),
    };
    if (kind === "score_summary") {
      const [summary] = await db.select(scoreSummary).from(quizResults)
        .innerJoin(quizzes, eq(quizResults.quizId, quizzes.id)).where(attemptFilters);
      return { kind, summary };
    }

    const month = sql`date_trunc('month', ${quizResults.completedAt})`;
    const trend = await db.select({ ...scoreSummary, month: sql<string>`to_char(${month}, 'YYYY-MM')`,
      totalMatches: learnerHistoryTotal })
      .from(quizResults).innerJoin(quizzes, eq(quizResults.quizId, quizzes.id)).where(attemptFilters)
      .groupBy(month).orderBy(sort === "newest" ? desc(month) : asc(month)).limit(learnerHistoryPageSize).offset(offset);
    return { kind, ...learnerHistoryPage(trend, offset) };
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user;
  }

  async getUserByGoogleId(googleId: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.googleId, googleId));
    return user;
  }

  async upsertUser(userData: UpsertUser): Promise<User> {
    const [user] = await db
      .insert(users)
      .values(userData)
      .onConflictDoUpdate({
        target: users.id,
        set: {
          ...userData,
          updatedAt: new Date(),
        },
      })
      .returning();
    return user;
  }

  async createUser(userData: Omit<UpsertUser, "id">): Promise<User> {
    const [user] = await db.insert(users).values(userData).returning();
    return user;
  }

  async updateUser(id: string, updates: Partial<UpsertUser>): Promise<User | undefined> {
    const [user] = await db
      .update(users)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(users.id, id))
      .returning();
    return user;
  }

  async createVerificationToken(
    userId: string,
    token: string,
    type: string,
    expiresAt: Date
  ): Promise<VerificationToken> {
    const [created] = await db
      .insert(verificationTokens)
      .values({ userId, token, type, expiresAt })
      .returning();
    return created;
  }

  async getVerificationToken(token: string): Promise<VerificationToken | undefined> {
    const [found] = await db
      .select()
      .from(verificationTokens)
      .where(and(eq(verificationTokens.token, token), gt(verificationTokens.expiresAt, new Date())));
    return found;
  }

  async getVerificationTokenByUserId(userId: string, token: string, type: string): Promise<VerificationToken | undefined> {
    const [found] = await db
      .select()
      .from(verificationTokens)
      .where(and(
        eq(verificationTokens.userId, userId),
        eq(verificationTokens.token, token),
        eq(verificationTokens.type, type),
        gt(verificationTokens.expiresAt, new Date())
      ));
    return found;
  }

  async deleteVerificationToken(token: string): Promise<void> {
    await db.delete(verificationTokens).where(eq(verificationTokens.token, token));
  }

  async deleteUserVerificationTokens(userId: string, type: string): Promise<void> {
    await db.delete(verificationTokens).where(and(
      eq(verificationTokens.userId, userId),
      eq(verificationTokens.type, type)
    ));
  }

  async verifyUserEmail(userId: string): Promise<void> {
    await db
      .update(users)
      .set({ emailVerified: true, updatedAt: new Date() })
      .where(eq(users.id, userId));
  }

  async saveQuiz(quiz: InsertQuiz & { id?: string }): Promise<Quiz> {
    const [savedQuiz] = await db.insert(quizzes).values({
      id: quiz.id,
      userId: quiz.userId,
      ragSourceId: quiz.ragSourceId,
      title: quiz.title,
      sourceText: quiz.sourceText,
      sourceImageUrl: quiz.sourceImageUrl,
      sourceImages: (quiz.sourceImages as string[]) || null,
      questions: quiz.questions as Question[],
      lecture: (quiz.lecture as GeneratedLecture | null) || null,
      difficulty: quiz.difficulty || "medium",
      category: quiz.category || "Others/General",
      generationMode: quiz.generationMode || "generate",
      isPublic: quiz.isPublic || 0,
    } as any).returning();
    return savedQuiz;
  }

  async getQuiz(id: string): Promise<Quiz | undefined> {
    const [quiz] = await db.select().from(quizzes).where(eq(quizzes.id, id));
    return quiz;
  }

  async getAllQuizzes(): Promise<Quiz[]> {
    return await db.select().from(quizzes).orderBy(desc(quizzes.createdAt));
  }

  async getQuizzesByUserId(userId: string): Promise<Quiz[]> {
    return await db.select().from(quizzes).where(eq(quizzes.userId, userId)).orderBy(desc(quizzes.createdAt));
  }

  async getQuizzesByUserIdLight(userId: string, limit?: number): Promise<(Omit<Quiz, "questions" | "sourceText" | "sourceImages" | "lecture"> & { questionCount: number })[]> {
    const query = db.select({
      id: quizzes.id,
      userId: quizzes.userId,
      folderId: quizzes.folderId,
      ragSourceId: quizzes.ragSourceId,
      title: quizzes.title,
      sourceImageUrl: quizzes.sourceImageUrl,
      difficulty: quizzes.difficulty,
      category: quizzes.category,
      generationMode: quizzes.generationMode,
      isPublic: quizzes.isPublic,
      isLinkShared: quizzes.isLinkShared,
      createdAt: quizzes.createdAt,
      questionCount: sql<number>`jsonb_array_length(${quizzes.questions})`,
    })
    .from(quizzes)
    .where(eq(quizzes.userId, userId))
    .orderBy(desc(quizzes.createdAt));
    
    return await (limit === undefined ? query : query.limit(limit));
  }

  async getDailyRevision(userId: string, date: string): Promise<DailyRevision | null> {
    // Select one eligible quiz in the database. Source documents, images, lectures,
    // and questions from the other candidates never leave the database.
    const result = await db.execute<{
      id: string; title: string; category: string | null; questions: Question[];
    }>(sql`
      WITH recent_created AS (
        SELECT id, created_at AS activity_at FROM quizzes
        WHERE user_id = ${userId}
        ORDER BY created_at DESC, id LIMIT 8
      ), candidates AS (
        SELECT id, min(priority) AS priority, max(activity_at) AS activity_at
        FROM (
          SELECT quiz_id AS id, 0 AS priority, max(completed_at) AS activity_at
          FROM quiz_results WHERE user_id = ${userId} GROUP BY quiz_id
          UNION ALL
          SELECT id, 1 AS priority, activity_at FROM recent_created
        ) activity
        GROUP BY id ORDER BY priority, activity_at DESC, id LIMIT 12
      ), eligible AS (
        SELECT q.id, q.title, q.category, mc.questions
        FROM quizzes q JOIN candidates c ON c.id = q.id
        CROSS JOIN LATERAL (
          SELECT jsonb_agg(question ORDER BY ordinal) AS questions
          FROM jsonb_array_elements(q.questions) WITH ORDINALITY AS items(question, ordinal)
          WHERE question->>'type' = 'multiple_choice'
            AND CASE WHEN jsonb_typeof(question->'options') = 'array'
              THEN jsonb_array_length(question->'options') >= 2 ELSE false END
        ) mc
        WHERE (q.user_id = ${userId} OR q.is_public = 1)
          AND jsonb_array_length(mc.questions) >= 4
      )
      SELECT id, title, category, questions FROM eligible ORDER BY id LIMIT 1
      OFFSET (SELECT CASE WHEN count(*) = 0 THEN 0
        ELSE mod(mod(${revisionDayNumber(date)}::bigint, count(*)) + count(*), count(*)) END
        FROM eligible)
    `);
    const quiz = result.rows[0];
    if (!quiz) return null;
    return {
      quiz: { id: quiz.id, title: quiz.title, category: quiz.category || "Others/General" },
      questions: selectRevisionQuestions(quiz.questions, quiz.id, date),
    };
  }

  async getPublicQuizzes(): Promise<PublicQuizSummary[]> {
    const results = await db
      .select({
        quiz: {
          id: quizzes.id,
          userId: quizzes.userId,
          title: quizzes.title,
          difficulty: quizzes.difficulty,
          category: quizzes.category,
          generationMode: quizzes.generationMode,
          isPublic: quizzes.isPublic,
          createdAt: quizzes.createdAt,
          questionCount: sql<number>`jsonb_array_length(${quizzes.questions})`,
          topicCount: sql<number>`coalesce(jsonb_array_length(${quizzes.lecture}->'topics'), 0)`,
        },
        author: {
          username: users.username,
          email: users.email,
          profileImageUrl: users.profileImageUrl,
        },
      })
      .from(quizzes)
      .leftJoin(users, eq(quizzes.userId, users.id))
      .where(eq(quizzes.isPublic, 1))
      .orderBy(desc(quizzes.createdAt));
    
    return results.map(r => ({
      ...r.quiz,
      questionCount: Number(r.quiz.questionCount),
      topicCount: Number(r.quiz.topicCount),
      isCurated: r.author?.email === "giahienhn@gmail.com",
      author: r.author ? {
        username: r.author.username,
        profileImageUrl: r.author.profileImageUrl,
      } : undefined,
    }));
  }

  async updateQuiz(id: string, updates: Partial<InsertQuiz & Pick<Quiz, "isLinkShared">>): Promise<Quiz | undefined> {
    const updateData: Record<string, unknown> = {};
    if (updates.title !== undefined) updateData.title = updates.title;
    if (updates.sourceText !== undefined) updateData.sourceText = updates.sourceText;
    if (updates.sourceImageUrl !== undefined) updateData.sourceImageUrl = updates.sourceImageUrl;
    if (updates.questions !== undefined) updateData.questions = updates.questions as Question[];
    if (updates.lecture !== undefined) updateData.lecture = updates.lecture as GeneratedLecture | null;
    if (updates.difficulty !== undefined) updateData.difficulty = updates.difficulty;
    if (updates.category !== undefined) updateData.category = updates.category;
    if (updates.isPublic !== undefined) updateData.isPublic = updates.isPublic;
    if (updates.isLinkShared !== undefined) updateData.isLinkShared = updates.isLinkShared;
    if (updates.folderId !== undefined) updateData.folderId = updates.folderId;
    if (updates.ragSourceId !== undefined) updateData.ragSourceId = updates.ragSourceId;
    if (updates.generationMode !== undefined) updateData.generationMode = updates.generationMode;
    
    const [updated] = await db.update(quizzes)
      .set(updateData)
      .where(eq(quizzes.id, id))
      .returning();
    return updated;
  }

  async updateVerifiedQuestion(quizId: string, original: Question, verified: Question, evidence: FeedbackEvidence): Promise<Quiz | undefined> {
    return db.transaction(async transaction => {
      const [quiz] = await transaction.select().from(quizzes)
        .where(eq(quizzes.id, quizId)).for("update");
      if (!quiz) return undefined;
      const currentEvidence = { sourceText: quiz.sourceText,
        images: [...(quiz.sourceImages || []), ...(quiz.sourceImageUrl ? [quiz.sourceImageUrl] : [])] };
      if (serializeFeedback(currentEvidence) !== serializeFeedback(evidence)) return undefined;
      const index = quiz.questions.findIndex(question => question.id === original.id);
      if (index < 0) return undefined;
      const current = quiz.questions[index];
      if (serializeFeedback(current) === serializeFeedback(verified)) return quiz;
      if (serializeFeedback(current) !== serializeFeedback(original)) return undefined;
      // Only feedback fields may be changed by verification.
      const questions = [...quiz.questions];
      questions[index] = { ...current, correctAnswer: verified.correctAnswer,
        explanation: verified.explanation, wrongAnswerExplanations: verified.wrongAnswerExplanations,
        feedbackVerification: verified.feedbackVerification };
      const [updated] = await transaction.update(quizzes).set({ questions })
        .where(eq(quizzes.id, quizId)).returning();
      return updated;
    });
  }

  async deleteQuiz(id: string): Promise<boolean> {
    await db.transaction(async (transaction) => {
      const [quiz] = await transaction.select({ ragSourceId: quizzes.ragSourceId })
        .from(quizzes)
        .where(eq(quizzes.id, id))
        .limit(1);
      await transaction.delete(quizResults).where(eq(quizResults.quizId, id));
      await transaction.delete(quizzes).where(eq(quizzes.id, id));
      // Each generated quiz owns one source; deleting it cascades to all vectors.
      if (quiz?.ragSourceId) {
        await transaction.delete(ragSources).where(eq(ragSources.id, quiz.ragSourceId));
      }
    });
    return true;
  }

  // Batch update folderId for multiple quizzes — 2 DB queries instead of N+M
  async batchUpdateQuizFolder(
    userId: string,
    toAdd: string[],
    toRemove: string[],
    folderId: string
  ): Promise<void> {
    const ops: Promise<any>[] = [];
    if (toAdd.length > 0) {
      ops.push(
        db.update(quizzes)
          .set({ folderId })
          .where(and(eq(quizzes.userId, userId), inArray(quizzes.id, toAdd)))
      );
    }
    if (toRemove.length > 0) {
      ops.push(
        db.update(quizzes)
          .set({ folderId: null } as any)
          .where(and(eq(quizzes.userId, userId), inArray(quizzes.id, toRemove)))
      );
    }
    await Promise.all(ops);
  }

  async saveQuizResult(result: InsertQuizResult): Promise<QuizResult> {
    return db.transaction(async (transaction) => {
      const [savedResult] = await transaction.insert(quizResults).values({
        quizId: result.quizId,
        userId: result.userId,
        answers: result.answers as Record<string, string>,
        score: result.score,
        totalQuestions: result.totalQuestions,
        correctAnswers: result.correctAnswers,
        wrongQuestionIds: (result.wrongQuestionIds || []) as string[],
        timeTaken: result.timeTaken || 0,
      } as any).returning();

      // A completed attempt must never remain resumable. Commit both changes together.
      if (result.userId) {
        await transaction.delete(quizProgress).where(and(
          eq(quizProgress.userId, result.userId),
          eq(quizProgress.quizId, result.quizId),
        ));
      }
      return savedResult;
    });
  }

  async getQuizResult(quizId: string): Promise<QuizResult | undefined> {
    const [result] = await db.select()
      .from(quizResults)
      .where(eq(quizResults.quizId, quizId))
      .orderBy(desc(quizResults.completedAt))
      .limit(1);
    return result;
  }

  async getQuizResultsByQuizId(quizId: string): Promise<QuizResult[]> {
    return await db.select()
      .from(quizResults)
      .where(eq(quizResults.quizId, quizId))
      .orderBy(desc(quizResults.completedAt));
  }

  async getQuizResultById(resultId: string): Promise<QuizResult | undefined> {
    const [result] = await db.select()
      .from(quizResults)
      .where(eq(quizResults.id, resultId))
      .limit(1);
    return result;
  }

  async getAttemptCountsByQuizIds(quizIds: string[], userId?: string): Promise<Map<string, number>> {
    if (quizIds.length === 0) return new Map();
    
    const condition = userId 
      ? and(inArray(quizResults.quizId, quizIds), eq(quizResults.userId, userId))
      : inArray(quizResults.quizId, quizIds);

    const rows = await db
      .select({ quizId: quizResults.quizId, cnt: count() })
      .from(quizResults)
      .where(condition)
      .groupBy(quizResults.quizId);

    return new Map(rows.map(r => [r.quizId, Number(r.cnt)]));
  }

  async getUserAverageAccuracy(userId: string): Promise<{ averageAccuracy: number; totalAttempts: number }> {
    // Single JOIN query — avoids the previous redundant getQuizzesByUserId call
    const allResults = await db
      .select({
        correctAnswers: quizResults.correctAnswers,
        totalQuestions: quizResults.totalQuestions,
      })
      .from(quizResults)
      .innerJoin(quizzes, eq(quizResults.quizId, quizzes.id))
      .where(eq(quizResults.userId, userId));

    if (allResults.length === 0) {
      return { averageAccuracy: 0, totalAttempts: 0 };
    }

    const totalCorrect = allResults.reduce((sum, r) => sum + r.correctAnswers, 0);
    const totalQuestionsSum = allResults.reduce((sum, r) => sum + r.totalQuestions, 0);
    const averageAccuracy = totalQuestionsSum > 0 ? Math.round((totalCorrect / totalQuestionsSum) * 100) : 0;

    return { averageAccuracy, totalAttempts: allResults.length };
  }

  async getUserResultHistory(userId: string): Promise<{ id: string; date: string; accuracy: number; quizTitle: string; correctAnswers: number; totalQuestions: number; category: string; quizId: string }[]> {
    const results = await db
      .select({
        id: quizResults.id,
        completedAt: quizResults.completedAt,
        correctAnswers: quizResults.correctAnswers,
        totalQuestions: quizResults.totalQuestions,
        quizId: quizResults.quizId,
        quizTitle: quizzes.title,
        category: quizzes.category,
      })
      .from(quizResults)
      .innerJoin(quizzes, eq(quizResults.quizId, quizzes.id))
      .where(eq(quizResults.userId, userId))
      .orderBy(desc(quizResults.completedAt));

    return results.map(r => ({
      id: r.id,
      date: r.completedAt.toISOString(),
      accuracy: r.totalQuestions > 0 ? Math.round((r.correctAnswers / r.totalQuestions) * 100) : 0,
      quizTitle: r.quizTitle,
      correctAnswers: r.correctAnswers,
      totalQuestions: r.totalQuestions,
      category: r.category || "Others/General",
      quizId: r.quizId,
    }));
  }

  // Comments
  async addComment(comment: InsertComment): Promise<QuizComment> {
    const [created] = await db.insert(quizComments).values(comment).returning();
    return created;
  }

  async getCommentsByQuizId(quizId: string): Promise<(QuizComment & { author: { username: string | null; profileImageUrl: string | null } })[]> {
    const results = await db
      .select({
        comment: quizComments,
        author: {
          username: users.username,
          profileImageUrl: users.profileImageUrl,
        },
      })
      .from(quizComments)
      .leftJoin(users, eq(quizComments.userId, users.id))
      .where(eq(quizComments.quizId, quizId))
      .orderBy(desc(quizComments.createdAt));
    
    return results.map(r => ({
      ...r.comment,
      author: r.author || { username: null, profileImageUrl: null },
    }));
  }

  async deleteComment(commentId: string, userId: string): Promise<boolean> {
    await db.delete(quizComments)
      .where(and(eq(quizComments.id, commentId), eq(quizComments.userId, userId)));
    return true;
  }

  // Votes
  async upsertVote(quizId: string, userId: string, voteType: number): Promise<QuizVote> {
    // Check if vote exists
    const [existing] = await db.select()
      .from(quizVotes)
      .where(and(eq(quizVotes.quizId, quizId), eq(quizVotes.userId, userId)));
    
    if (existing) {
      const [updated] = await db.update(quizVotes)
        .set({ voteType })
        .where(and(eq(quizVotes.quizId, quizId), eq(quizVotes.userId, userId)))
        .returning();
      return updated;
    } else {
      const [created] = await db.insert(quizVotes)
        .values({ quizId, userId, voteType })
        .returning();
      return created;
    }
  }

  async removeVote(quizId: string, userId: string): Promise<boolean> {
    await db.delete(quizVotes)
      .where(and(eq(quizVotes.quizId, quizId), eq(quizVotes.userId, userId)));
    return true;
  }

  async getVotesByQuizId(quizId: string): Promise<{ upvotes: number; downvotes: number }> {
    const votes = await db.select()
      .from(quizVotes)
      .where(eq(quizVotes.quizId, quizId));
    
    const upvotes = votes.filter(v => v.voteType === 1).length;
    const downvotes = votes.filter(v => v.voteType === -1).length;
    
    return { upvotes, downvotes };
  }

  async getUserVote(quizId: string, userId: string): Promise<number | null> {
    const [vote] = await db.select()
      .from(quizVotes)
      .where(and(eq(quizVotes.quizId, quizId), eq(quizVotes.userId, userId)));
    return vote?.voteType || null;
  }

  async getUserRecommendationData(userId: string): Promise<{
    hasData: boolean;
    userCategories: string[];
    weakCategories: string[];
    recentQuizIds: string[];
  }> {
    // Get quizzes the user has taken (from quiz results with userId)
    const userResults = await db.select({
      quizId: quizResults.quizId,
      correctAnswers: quizResults.correctAnswers,
      totalQuestions: quizResults.totalQuestions,
    })
      .from(quizResults)
      .where(eq(quizResults.userId, userId))
      .orderBy(desc(quizResults.completedAt));

    // Also get quizzes the user has created (ordered by creation date)
    const userCreatedQuizzes = await db.select({
      id: quizzes.id,
    })
      .from(quizzes)
      .where(eq(quizzes.userId, userId))
      .orderBy(desc(quizzes.createdAt));
    
    // Build recentQuizIds preserving recency order from results first
    const recentTakenQuizIds: string[] = [];
    const seenIds = new Set<string>();
    for (const result of userResults) {
      if (!seenIds.has(result.quizId)) {
        recentTakenQuizIds.push(result.quizId);
        seenIds.add(result.quizId);
      }
    }
    
    // Add created quiz IDs
    const createdQuizIds = userCreatedQuizzes.map(q => q.id);
    for (const id of createdQuizIds) {
      if (!seenIds.has(id)) {
        seenIds.add(id);
      }
    }
    
    const allUserQuizIds = Array.from(seenIds);
    
    // User has data if they've created quizzes OR taken quizzes with tracked results
    const hasCreatedQuizzes = userCreatedQuizzes.length > 0;
    const hasTakenQuizzes = userResults.length > 0;
    
    if (!hasCreatedQuizzes && !hasTakenQuizzes) {
      return { hasData: false, userCategories: [], weakCategories: [], recentQuizIds: [] };
    }

    // Get quiz details for category lookup
    const quizDetails = await db.select({
      id: quizzes.id,
      category: quizzes.category,
    })
      .from(quizzes)
      .where(inArray(quizzes.id, allUserQuizIds));
    
    const quizMap = new Map(quizDetails.map(q => [q.id, q]));

    // Get categories from quizzes the user has interacted with
    const userCategories = Array.from(new Set(
      quizDetails.map(q => q.category || "Others/General")
    ));

    // Calculate accuracy per category from results
    const categoryStats: Record<string, { correct: number; total: number }> = {};
    
    for (const result of userResults) {
      const quiz = quizMap.get(result.quizId);
      if (!quiz) continue;
      
      const category = quiz.category || "Others/General";
      if (!categoryStats[category]) {
        categoryStats[category] = { correct: 0, total: 0 };
      }
      categoryStats[category].correct += result.correctAnswers;
      categoryStats[category].total += result.totalQuestions;
    }

    // Find weak categories (accuracy below 70%)
    const weakCategories = Object.entries(categoryStats)
      .filter(([_, stats]) => stats.total > 0 && (stats.correct / stats.total) < 0.7)
      .map(([category]) => category);

    // Use recency-ordered quiz IDs for exclusion (taken quizzes first, then created)
    const recentQuizIds = [...recentTakenQuizIds, ...createdQuizIds.filter(id => !recentTakenQuizIds.includes(id))].slice(0, 30);

    return {
      hasData: true,
      userCategories,
      weakCategories,
      recentQuizIds,
    };
  }

  // Quiz Progress methods
  async getQuizProgressSummaries(userId: string): Promise<QuizProgressSummary[]> {
    const rows = await db.select({
      id: quizProgress.id, userId: quizProgress.userId, quizId: quizProgress.quizId,
      answers: quizProgress.answers, checkedQuestions: quizProgress.checkedQuestions,
      currentIndex: quizProgress.currentIndex, retryAnswers: quizProgress.retryAnswers,
      retryCheckedQuestions: quizProgress.retryCheckedQuestions, timeTaken: quizProgress.timeTaken,
      savedAt: quizProgress.savedAt,
      quiz: {
        id: quizzes.id, userId: quizzes.userId, title: quizzes.title,
        difficulty: quizzes.difficulty, category: quizzes.category,
        generationMode: quizzes.generationMode, isPublic: quizzes.isPublic,
        questionCount: sql<number>`jsonb_array_length(${quizzes.questions})`,
      },
      wrongQuestionCount: sql<number>`(SELECT count(*)::integer
        FROM jsonb_array_elements(${quizzes.questions}) AS items(question)
        WHERE nullif(${quizProgress.answers}->>(question->>'id'), '') IS NOT NULL
          AND lower(btrim(${quizProgress.answers}->>(question->>'id')))
            <> lower(btrim(question->>'correctAnswer')))`,
    }).from(quizProgress).innerJoin(quizzes, eq(quizProgress.quizId, quizzes.id))
      .where(and(eq(quizProgress.userId, userId), or(eq(quizzes.userId, userId), eq(quizzes.isPublic, 1), eq(quizzes.isLinkShared, true))))
      .orderBy(desc(quizProgress.savedAt), quizProgress.id);
    return rows.map(row => ({ ...row, savedAt: row.savedAt.toISOString() }));
  }

  async getQuizProgressDetail(userId: string, quizId: string): Promise<QuizProgressDetail | undefined> {
    const [row] = await db.select({ progress: quizProgress, quiz: quizzes })
      .from(quizProgress).innerJoin(quizzes, eq(quizProgress.quizId, quizzes.id))
      .where(and(eq(quizProgress.userId, userId), eq(quizProgress.quizId, quizId),
        or(eq(quizzes.userId, userId), eq(quizzes.isPublic, 1), eq(quizzes.isLinkShared, true))))
      .orderBy(desc(quizProgress.savedAt)).limit(1);
    return row ? { ...row.progress, quiz: row.quiz } : undefined;
  }

  async getQuizProgressByUserId(userId: string): Promise<(QuizProgress & { quiz: any })[]> {
    const results = await db
      .select({
        progress: quizProgress,
        quiz: {
          id: quizzes.id,
          userId: quizzes.userId,
          title: quizzes.title,
          difficulty: quizzes.difficulty,
          category: quizzes.category,
          generationMode: quizzes.generationMode,
          isPublic: quizzes.isPublic,
          isLinkShared: quizzes.isLinkShared,
          sourceImageUrl: quizzes.sourceImageUrl,
          sourceImages: quizzes.sourceImages,
          sourceText: quizzes.sourceText,
          createdAt: quizzes.createdAt,
          questions: quizzes.questions,
          questionCount: sql<number>`jsonb_array_length(${quizzes.questions})`,
        },
      })
      .from(quizProgress)
      .innerJoin(quizzes, eq(quizProgress.quizId, quizzes.id))
      .where(eq(quizProgress.userId, userId))
      .orderBy(desc(quizProgress.savedAt));

    return results.map(r => ({
      ...r.progress,
      quiz: r.quiz,
    }));
  }

  async saveQuizProgress(progress: InsertQuizProgress): Promise<QuizProgress & { quiz: Quiz }> {
    // Upsert: delete existing progress for this user+quiz, then insert new
    await db.delete(quizProgress)
      .where(and(
        eq(quizProgress.userId, progress.userId),
        eq(quizProgress.quizId, progress.quizId)
      ));

    const [saved] = await db.insert(quizProgress)
      .values({
        userId: progress.userId,
        quizId: progress.quizId,
        answers: progress.answers as Record<string, string>,
        checkedQuestions: (progress.checkedQuestions as string[]) || [],
        currentIndex: progress.currentIndex ?? 0,
        retryAnswers: (progress.retryAnswers as Record<string, string>) ?? {},
        retryCheckedQuestions: (progress.retryCheckedQuestions as string[]) || [],
        shortAnswerGradingResults: (progress.shortAnswerGradingResults as Record<string, any>) ?? {},
        timeTaken: progress.timeTaken || 0,
      } as any)
      .returning();

    // Fetch the quiz to return joined data
    const quiz = await this.getQuiz(progress.quizId);
    if (!quiz) {
      throw new Error("Quiz not found");
    }

    return { ...saved, quiz };
  }

  async deleteQuizProgress(userId: string, quizId: string): Promise<boolean> {
    await db.delete(quizProgress)
      .where(and(
        eq(quizProgress.userId, userId),
        eq(quizProgress.quizId, quizId)
      ));
    return true;
  }

  async createFolder(folder: InsertFolder): Promise<Folder> {
    const [created] = await db.insert(folders).values(folder).returning();
    return created;
  }

  async getFoldersByUserId(userId: string): Promise<Folder[]> {
    return db.select().from(folders).where(eq(folders.userId, userId)).orderBy(folders.name);
  }

  async updateFolder(id: string, userId: string, name: string): Promise<Folder | undefined> {
    const [updated] = await db.update(folders)
      .set({ name })
      .where(and(eq(folders.id, id), eq(folders.userId, userId)))
      .returning();
    return updated;
  }

  async deleteFolder(id: string, userId: string): Promise<boolean> {
    const result = await db.delete(folders)
      .where(and(eq(folders.id, id), eq(folders.userId, userId)));
    return true;
  }

  async toggleFolderPin(id: string, userId: string): Promise<Folder | undefined> {
    const existing = await db.select().from(folders)
      .where(and(eq(folders.id, id), eq(folders.userId, userId)))
      .limit(1);
    if (existing.length === 0) return undefined;
    const [updated] = await db.update(folders)
      .set({ pinnedToSidebar: !existing[0].pinnedToSidebar })
      .where(and(eq(folders.id, id), eq(folders.userId, userId)))
      .returning();
    return updated;
  }

  async saveBugReport(report: InsertBugReport): Promise<BugReport> {
    const [saved] = await db.insert(bugReports).values(report).returning();
    return saved;
  }
}

export const storage = new DatabaseStorage();
