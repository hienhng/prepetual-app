import { z } from "zod";
import type { QuestionType } from "../shared/schema.js";
import { normalizeExamLabel, separateItemAnswer, sourceChoiceMarkers, type SourceItem } from "./import-source.js";
import { inventoryNumberedQuestions, QuizImportError, splitExamAnswerKeys, type ImportSourceCheck } from "./quiz-import.js";

const choiceLabels = z.array(z.string().trim().regex(/^[A-H]$/iu).transform(label => label.toUpperCase())).max(8);
const pageSchema = z.object({
  transcription: z.string().trim().min(1),
  questions: z.array(z.object({
    label: z.string().min(1),
    type: z.enum(["multiple_choice", "selection", "true_false", "short_answer", "unknown"]),
    optionLabels: choiceLabels,
    expectedOptionLabels: choiceLabels,
    continuesOnNextPage: z.boolean(),
    unreadable: z.boolean(),
    truthStatements: z.boolean().default(false),
  })),
  leadingOptionLabels: choiceLabels,
});
export type VerifiedExamImagePage = z.infer<typeof pageSchema>;

const optionsIn = (text: string) => sourceChoiceMarkers(text).map(marker => marker.label);
function questionOptions(item: SourceItem, verifiedLabels: string[]) {
  const { text } = separateItemAnswer(item);
  const markers = sourceChoiceMarkers(text, verifiedLabels);
  const displayed = markers.map(marker => marker.label);
  const sorted = [...displayed].sort();
  const complete = sorted.every((label, index) => label === String.fromCharCode(65 + index));
  return { displayed, byLabel: complete ? sorted : displayed };
}

function matchesOptionLabels(actual: ReturnType<typeof questionOptions>, expected: string[]) {
  const matches = (labels: string[]) => labels.length === expected.length && labels.every((label, index) => label === expected[index]);
  return matches(actual.byLabel) || matches(actual.displayed);
}

export class ExamImagePageReviewError extends QuizImportError {
  constructor(message: string, readonly feedback: string) {
    super(message);
    this.name = "ExamImagePageReviewError";
  }
}

/** The independent visual inventory must agree with the reconciled transcript,
 * including occurrences: sets would hide invented duplicate questions. */
export function parseExamImagePageReview(value: unknown): VerifiedExamImagePage {
  const result = pageSchema.safeParse(value);
  if (!result.success) {
    const fields = result.error.issues.slice(0, 5).map(issue => issue.path.join(".") || "response").join(", ");
    throw new ExamImagePageReviewError("Image review did not return complete question coverage. Please retry the import.", `These JSON fields were missing or invalid: ${fields}.`);
  }
  const page = result.data;
  if (/^\s*\[(?:Note\b|Bottom sheet\b)/imu.test(page.transcription)) {
    throw new ExamImagePageReviewError("Image review included commentary in the exam text. Please retry the import.", "Remove bracketed commentary about the photo or other sheets from the transcription.");
  }
  const { questionText } = splitExamAnswerKeys(page.transcription);
  const inventory = inventoryNumberedQuestions(questionText, page.questions.length > 0) || [];
  const coverageError = "Image review question/option coverage does not match the transcription. Please retry the import.";
  if (inventory.length !== page.questions.length) {
    throw new ExamImagePageReviewError(coverageError, `The transcript had ${inventory.length} recognizable numbered headings and the inventory had ${page.questions.length}. Put each printed heading on its own line and verify every occurrence against the image.`);
  }
  for (const [index, item] of inventory.entries()) {
    const question = page.questions[index];
    if (normalizeExamLabel(item.label) !== normalizeExamLabel(question.label)) {
      throw new ExamImagePageReviewError(coverageError, `The heading at position ${index + 1} disagreed with its inventory label. Verify the exact printed label and reading order.`);
    }
    const actual = questionOptions(item, question.optionLabels);
    if (!matchesOptionLabels(actual, question.optionLabels)) {
      throw new ExamImagePageReviewError(coverageError, `For numbered heading ${index + 1} in reading order, the transcript had choice labels [${actual.displayed.join(", ")}] and the inventory had [${question.optionLabels.join(", ")}]. Check the original image and put each visible choice on its own line.`);
    }
  }
  const prefix = inventory[0]?.context;
  if (prefix !== undefined && JSON.stringify(optionsIn(prefix)) !== JSON.stringify(page.leadingOptionLabels)) {
    throw new ExamImagePageReviewError("Image review omitted page-continuation choices. Please retry the import.", "The labels before the first question heading disagreed with leadingOptionLabels. Check which choices visibly continue the previous page.");
  }
  return page;
}

/** Join only verified source text; metadata and page boundaries remain separate.
 * A single newline allows a stem or option to continue onto the next page. */
export function joinVerifiedExamImagePages(pages: VerifiedExamImagePage[]) {
  const coverage = pages.flatMap(page => page.questions);
  const text = pages.map(page => page.transcription.trim()).join("\n");
  // Unnumbered exams retain their existing line-inventory parser after visual
  // reconciliation; never fabricate printed question numbers.
  if (!coverage.length) return { text, sourceChecks: undefined, pages };
  const { questionText } = splitExamAnswerKeys(text);
  const inventory = inventoryNumberedQuestions(questionText, true);
  if (!inventory || inventory.length !== coverage.length || inventory.some((item, index) =>
    normalizeExamLabel(item.label) !== normalizeExamLabel(coverage[index].label))) {
    throw new QuizImportError("The verified image pages could not be joined without losing question boundaries. Please retry in page order.");
  }
  // Consecutive page numbers must not overlap or skip inside an uninterrupted
  // numbered section. A restart at 1 is a legitimate new exam/section.
  // Never remove repeated text or labels automatically.
  const numbers = coverage.map(item => Number(item.label.match(/\d+/u)?.[0]));
  const sequenceIssue = numbers.some((number, index) => index > 0 && number !== 1 && number !== numbers[index - 1] + 1);
  const sourceChecks: ImportSourceCheck[] = coverage.map((question, index) => {
    const actual = questionOptions(inventory[index], question.expectedOptionLabels.length ? question.expectedOptionLabels : question.optionLabels);
    const expected = question.expectedOptionLabels;
    let reason: string | undefined;
    if (sequenceIssue) reason = "The photographed question numbering has a gap or overlap. Confirm source coverage before scoring.";
    if (question.unreadable || /\[(?:unreadable|unresolved)\b/iu.test(inventory[index].text)) {
      reason = "Essential source text is unreadable. Check the original image before scoring.";
    }
    if (expected.length && !matchesOptionLabels(actual, expected)) {
      reason = "Some original answer choices are missing or out of order. Upload the continuation or review the source before scoring.";
    }
    if ((question.type === "multiple_choice" || question.type === "selection") && actual.displayed.length < 2) {
      reason = "Original answer choices are missing. Upload the continuation or review the source before scoring.";
    }
    if (question.continuesOnNextPage && index === coverage.length - 1) {
      reason = "The final question continues beyond the supplied images. Upload the next page before scoring.";
    }
    const optionCount = question.type === "short_answer" || question.type === "true_false" ? undefined : actual.displayed.length || undefined;
    return { label: question.label, type: question.type === "unknown" ? undefined : question.type as QuestionType, truthStatements: question.truthStatements, optionCount, reason };
  });
  return { text, sourceChecks, pages };
}

export async function prepareExamImageSource(images: string[], deps: {
  transcribe: (image: string) => Promise<string>;
  verify: (image: string, transcription: string, sectionInstructions: string, feedback?: string) => Promise<VerifiedExamImagePage>;
}) {
  const pages: VerifiedExamImagePage[] = [];
  let sectionInstructions = "";
  for (const [index, image] of images.entries()) {
    const initial = await deps.transcribe(image);
    const page = await deps.verify(image, initial, sectionInstructions).catch(error => {
      if (!(error instanceof ExamImagePageReviewError)) throw error;
      return deps.verify(image, initial, sectionInstructions, error.feedback).catch(retryError => {
        if (!(retryError instanceof ExamImagePageReviewError)) throw retryError;
        throw new ExamImagePageReviewError(`Could not verify exam image ${index + 1}. ${retryError.message}`, retryError.feedback);
      });
    });
    pages.push(page);
    const sections = page.transcription.split(/\r?\n/u).filter(line => /(?:Phần|Section|Part|mỗi câu hỏi|chỉ chọn|đúng sai|trả lời ngắn)/iu.test(line));
    if (sections.length) sectionInstructions = sections.join("\n").slice(-2_000);
  }
  return joinVerifiedExamImagePages(pages);
}
