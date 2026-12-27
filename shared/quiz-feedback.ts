import type { Question } from "./schema.js";
import { isCorrectOption, isValidSelectionQuestion } from "./selection-answer.js";

export function getQuestionFeedbackSignature(question: Question): string {
  return JSON.stringify([question.type, question.question, question.options, question.correctAnswer,
    question.selectionMode, question.explanation, question.imageUrl, question.sourceChunkIds,
    Object.entries(question.wrongAnswerExplanations || {}).sort(([a], [b]) => a.localeCompare(b)),
    ...(question.sourceMarkedAnswer ? [question.sourceMarkedAnswer] : [])]);
}

export function getSourceMarkedFeedback(question: Question, selectedAnswer: string) {
  const answer = question.sourceMarkedAnswer;
  const explanation = question.explanation;
  if (question.type !== "multiple_choice" || question.importReview || !answer || answer !== question.correctAnswer ||
      !explanation?.trim() || !question.options?.includes(answer) || !question.options.includes(selectedAnswer)) return;
  const isCorrect = selectedAnswer === answer;
  const wrongExplanation = isCorrect ? "" : explanation.startsWith("Tài liệu đánh dấu")
    ? "Câu trả lời của bạn khác với phương án được đánh dấu trong tài liệu."
    : "Your answer differs from the option marked in the source.";
  return {
    question, sourceMarked: true as const, correctAnswer: answer, isCorrect, explanation, wrongExplanation,
    optionExplanations: isCorrect ? { [answer]: explanation } : { [answer]: explanation, [selectedAnswer]: wrongExplanation },
    wrongAnswerExplanations: isCorrect ? {} : { [selectedAnswer]: wrongExplanation },
  };
}

export function hasCompleteQuestionFeedback(question: Question): boolean {
  if (question.importReview || !question.explanation?.trim() || !question.correctAnswer.trim()) return false;
  if (question.type === "short_answer") return true;
  const options = question.type === "true_false" ? ["True", "False"] : question.options || [];
  if (options.length < 2 || options.some(option => !option.trim()) || new Set(options).size !== options.length) return false;
  if (question.type === "selection" ? !isValidSelectionQuestion(question)
    : options.filter(option => isCorrectOption(option, question)).length !== 1) return false;
  // Wrong-option feedback is requested after submission and is not a prerequisite
  // for a verified answer key. Supplied legacy feedback must still be coherent.
  return Object.entries(question.wrongAnswerExplanations || {}).every(([option, explanation]) =>
    options.includes(option) && !isCorrectOption(option, question) && Boolean(explanation.trim()));
}

export function hasPreparedQuestionFeedback(question: Question): boolean {
  return hasCompleteQuestionFeedback(question) && question.feedbackVerification?.version === 2 &&
    question.feedbackVerification.signature === getQuestionFeedbackSignature(question);
}

/** Called only after a server-side audit has approved the final feedback. */
export function markQuestionFeedbackPrepared(question: Question): Question {
  return { ...question, feedbackVerification: { version: 2, signature: getQuestionFeedbackSignature(question) } };
}
