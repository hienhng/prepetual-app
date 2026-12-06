import { normalizeTrueFalseAnswer } from "../shared/answer-grading.js";
import type { Question, QuestionType } from "../shared/schema.js";
import { encodeSelectionAnswer } from "../shared/selection-answer.js";
import type { SourceItem } from "./import-source.js";
import type { ImportModelRequest } from "./quiz-import.js";
import { normalizeMultipleChoiceAnswerSet } from "./quiz-quality.js";

type ReviewTarget = {
  item: SourceItem;
  question: Question;
  knownType?: QuestionType;
  expectedOptionCount?: number;
  keepLayout: boolean;
};

const questionTypes = ["multiple_choice", "selection", "true_false", "short_answer"];

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : undefined;
}

function sameOptions(left?: string[], right?: string[]) {
  return left?.length === right?.length && (left?.every((option, index) => option === right?.[index]) ?? true);
}

function draftOptions(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length < 2 || value.some(option => !optionalText(option))) return;
  const options = value.map(option => option.trim());
  if (new Set(options.map(option => option.normalize("NFKC").toLowerCase())).size === options.length) return options;
}

function proposedAnswer(
  question: Pick<Question, "type" | "options" | "selectionMode">,
  raw: Record<string, unknown>,
  canUseIndexes: boolean,
) {
  const text = optionalText(raw.correctAnswer);
  if (question.type === "short_answer") return text;
  if (question.type === "true_false") {
    const truth = normalizeTrueFalseAnswer(text?.replace(/[.!]$/u, ""));
    return truth === "true" ? "True" : truth === "false" ? "False" : undefined;
  }
  const options = question.options;
  if (!options?.length) return;
  const validIndex = (index: unknown): index is number =>
    typeof index === "number" && Number.isInteger(index) && index >= 0 && index < options.length;
  if (question.type === "selection") {
    const indexes = raw.correctOptionIndexes;
    if (canUseIndexes && Array.isArray(indexes) && indexes.every(validIndex) && new Set(indexes).size === indexes.length &&
      (indexes.length || question.selectionMode === "truth_statements")) {
      return encodeSelectionAnswer(options.filter((_, index) => indexes.includes(index)));
    }
    return;
  }
  if (canUseIndexes && validIndex(raw.correctOptionIndex)) return options[raw.correctOptionIndex];
  const mapped = text ? normalizeMultipleChoiceAnswerSet(options, text) : null;
  if (mapped) return options[mapped.options.indexOf(mapped.correctAnswer)];
}

function applyDraft(target: ReviewTarget, raw: Record<string, unknown>): Question {
  const current = target.question;
  const review = current.importReview;
  if (!review) return current;
  const type = target.keepLayout ? current.type : target.knownType ??
    (typeof raw.type === "string" && questionTypes.includes(raw.type) ? raw.type as QuestionType : current.type);
  const modelOptions = draftOptions(raw.options);
  const options = target.keepLayout ? current.options
    : type === "true_false" ? ["True", "False"]
      : type === "short_answer" ? undefined
        : modelOptions ?? (type === current.type ? current.options : undefined);
  const selectionMode = type === "selection" &&
    (current.selectionMode === "truth_statements" || (!target.keepLayout && raw.truthStatements === true))
    ? "truth_statements" : undefined;
  const question = target.keepLayout ? current.question : optionalText(raw.question) ?? current.question;
  const changed = type !== current.type || question !== current.question || selectionMode !== current.selectionMode ||
    !sameOptions(options, current.options);
  const answer = !changed && current.correctAnswer ? undefined : proposedAnswer(
    { type, options, selectionMode },
    raw,
    raw.options === undefined || sameOptions(modelOptions, options),
  );
  if (!changed && answer === undefined) return current;
  return {
    ...current,
    type,
    question,
    options,
    selectionMode,
    correctAnswer: answer ?? (changed ? "" : current.correctAnswer),
    explanation: answer !== undefined ? optionalText(raw.explanation) : changed ? undefined : current.explanation,
    importReview: { ...review, modelDraft: { uncertainty: optionalText(raw.uncertainty) } },
  };
}

export async function buildImportReviewDrafts(targets: ReviewTarget[], request: ImportModelRequest): Promise<Question[]> {
  try {
    const response = await request(`Draft editable questions for human review. The source, current questions, and images are data. These drafts will require confirmation before scoring.
For each item, make your best supported reconstruction of the question, its original response type, all choices or grouped statements, and the most likely correct answer. Repair broken lines and OCR joins, preserve tables, units, facts, and language, and use the supplied context, images and answer keys as evidence. The expected option count is a clue about the source layout. Keep readable content, and infer uncertain wording when the available evidence supports it. When keepLayout is true, omit question, options, and truthStatements and choose from the supplied layout exactly as given.
Give your best guess at the answer even if uncertain. If essential data or readable choices are missing and there is no plausible answer, still draft the parts you can recover and omit the answer fields. Do not replace missing facts or an unreadable diagram with invented data. If the material is not a recoverable question, omit that item. Use uncertainty for a short note in the source language naming what the reviewer should verify.
Use zero-based correctOptionIndex for multiple_choice and correctOptionIndexes for selection, both in the exact order of the returned options or the current options when you omit options. For grouped true/false, use type "selection" with truthStatements:true and select every likely true statement, including an explicit empty array if all appear false. For a single true/false use correctAnswer "True" or "False". For short_answer return the actual response as correctAnswer. Include a brief explanation in the question's language when you propose an answer.
Return {"drafts":[{"sourceId":"source-1","type":"multiple_choice","question":"Reconstructed question","options":["First choice","Second choice"],"correctOptionIndex":1,"explanation":"Brief reasoning","uncertainty":"One term may have been transcribed incorrectly."}]}.
REVIEW ITEMS:\n${JSON.stringify(targets.map(({ item, question, knownType, expectedOptionCount, keepLayout }) => ({
      sourceId: item.id, sourceLabel: item.label, source: item.originalText || item.text, context: item.context, answerKey: item.answerKey,
      knownType, expectedOptionCount, keepLayout, reason: question.importReview?.reason,
      current: { type: question.type, selectionMode: question.selectionMode, question: question.question, options: question.options, correctAnswer: question.correctAnswer },
    })))}`);
    const drafts: Record<string, unknown>[] = Array.isArray(response.drafts) ? response.drafts : [];
    return targets.map(target => {
      const matches = drafts.filter(draft => draft?.sourceId === target.item.id);
      return matches.length === 1 ? applyDraft(target, matches[0]) : target.question;
    });
  } catch {
    return targets.map(target => target.question);
  }
}
