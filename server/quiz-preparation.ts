import type { Question } from "../shared/schema.js";
import { getQuestionFeedbackSignature, hasPreparedQuestionFeedback } from "../shared/quiz-feedback.js";

/** Saving edits never calls AI. Only unchanged server-verified feedback may be reused. */
export function preserveVerifiedQuizQuestions(questions: Question[], originals: Question[]): Question[] {
  const saved = new Map(originals.map(question => [question.id, question]));
  return questions.map(question => {
    const original = saved.get(question.id);
    const { sourceMarkedAnswer: _untrustedMark, feedbackVerification: _untrusted, ...candidate } = question;
    const savedMark = original?.sourceMarkedAnswer;
    const unchanged = original && !question.importReview && getQuestionFeedbackSignature(original) ===
      getQuestionFeedbackSignature(savedMark ? { ...candidate, sourceMarkedAnswer: savedMark } : candidate);
    if (unchanged && (savedMark || hasPreparedQuestionFeedback(original))) return original;
    if (savedMark && candidate.explanation === original?.explanation) delete candidate.explanation;
    return candidate;
  });
}
