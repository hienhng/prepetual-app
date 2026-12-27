import { z } from "zod";
import type { QuestionType } from "../shared/schema.js";
import { readAnswerFormatting, removeFormattedTextSpans } from "./answer-formatting.js";
import { normalizeExamLabel, separateItemAnswer, sourceChoiceMarkers, type SourceItem } from "./import-source.js";
import { inventoryNumberedQuestions, QuizImportError, splitExamAnswerKeys, type ImportSourceCheck } from "./quiz-import.js";

const choiceLabels = z.array(z.string().trim().regex(/^[A-H]$/iu).transform(label => label.toUpperCase())).max(8);
const pageSchema = z.object({
  transcription: z.string().trim().min(1),
  pageNumber: z.number().int().positive().nullish().transform(number => number ?? undefined),
  questions: z.array(z.object({
    label: z.string().min(1),
    type: z.enum(["multiple_choice", "selection", "true_false", "short_answer", "unknown"]),
    optionLabels: choiceLabels,
    expectedOptionLabels: choiceLabels,
    optionCount: z.number().int().nonnegative().optional(),
    expectedOptionCount: z.number().int().nonnegative().optional(),
    continuesOnNextPage: z.boolean(),
    unreadable: z.boolean(),
    truthStatements: z.boolean().default(false),
  })),
  leadingOptionLabels: choiceLabels,
  leadingOptionCount: z.number().int().nonnegative().optional(),
});
export type VerifiedExamImagePage = z.infer<typeof pageSchema>;
export type ExamPageOrderEvidence = {
  imageNumber: number;
  pageNumber?: number;
  questionLabels: string[];
  leadingOptionLabels: string[];
  lastQuestionContinues: boolean;
  openingText: string;
  closingText: string;
};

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
  constructor(message: string, readonly feedback: string, readonly partialPage?: VerifiedExamImagePage) {
    super(message);
    this.name = "ExamImagePageReviewError";
  }
}

function matchVisualHeadings(page: VerifiedExamImagePage, inventory: SourceItem[]) {
  const labels = page.questions.map(question => normalizeExamLabel(question.label));
  if (!labels.length || inventory.length > labels.length ||
      (inventory.length < labels.length && new Set(labels).size !== labels.length)) return;
  const matched = new Map<number, SourceItem>();
  let last = -1;
  for (const item of inventory) {
    const index = labels.indexOf(normalizeExamLabel(item.label), last + 1);
    if (index < 0) return;
    matched.set(index, item);
    last = index;
  }
  return matched;
}

function discardExtraChoices(page: VerifiedExamImagePage, inventory: SourceItem[], source: ReturnType<typeof splitExamAnswerKeys>): VerifiedExamImagePage {
  const matched = matchVisualHeadings(page, inventory);
  if (!matched) return page;
  const plain = readAnswerFormatting(source.formattedQuestionText).text;
  const leading = plain.length - plain.trimStart().length;
  const spans: { start: number; end: number }[] = [];
  for (const [index, item] of matched) {
    const question = page.questions[index];
    if (item.sourceOffset === undefined || question.optionCount !== undefined || !question.optionLabels.length) continue;
    const allowed = new Set([...question.optionLabels, ...question.expectedOptionLabels]);
    const { text } = separateItemAnswer(item);
    const markers = sourceChoiceMarkers(text, question.optionLabels);
    const firstExpected = markers.findIndex(marker => question.optionLabels.includes(marker.label));
    if (firstExpected < 0) continue;
    for (const [position, marker] of markers.entries()) {
      if (allowed.has(marker.label)) continue;
      if (position < firstExpected && !marker.lineLeading && markers[firstExpected].lineLeading) continue;
      const offset = leading + item.sourceOffset;
      const nextChoice = markers[position + 1]?.start ?? text.length;
      const paragraphBreak = text.slice(marker.end, nextChoice).search(/\n[ \t]*\n/u);
      // Keep the separator before the following choice and any adjacent answer key.
      spans.push({ start: offset + marker.start, end: offset + (paragraphBreak < 0 ? nextChoice : marker.end + paragraphBreak) });
    }
  }
  if (!spans.length) return page;
  const body = removeFormattedTextSpans(source.formattedQuestionText, spans).trim();
  return { ...page, pageNumber: page.pageNumber ?? printedPageNumber(page.transcription),
    transcription: [body, source.answerKey].filter(Boolean).join("\n\n") };
}

/** A missing portion can be drafted later when the surviving source headings
 * still line up with the visual inventory. Keep their original text and marks. */
function retainPartialPage(page: VerifiedExamImagePage, inventory: SourceItem[], source: ReturnType<typeof splitExamAnswerKeys>): VerifiedExamImagePage | undefined {
  const matched = matchVisualHeadings(page, inventory);
  if (!matched) return;
  const lines = source.formattedQuestionText.split("\n");
  const missingHeadings = new Map<number, string[]>();
  const questions: VerifiedExamImagePage["questions"] = [];
  for (const [index, question] of page.questions.entries()) {
    const item = matched.get(index);
    if (!item) {
      const placeholder = `${question.label.trim()} [unreadable]`;
      const placeholderItems = inventoryNumberedQuestions(placeholder, true);
      if (placeholderItems?.length !== 1 || placeholderItems[0].text !== "[unreadable]") return;
      const next = [...matched.entries()].find(([position]) => position > index)?.[1];
      const wholePageItem = !inventory.length && page.questions.length === 1 && !(page.leadingOptionCount ?? page.leadingOptionLabels.length);
      const line = next ? source.questionText.slice(0, next.headingOffset).split("\n").length - 1 : wholePageItem ? 0 : lines.length;
      const placeholders = missingHeadings.get(line) || [];
      placeholders.push(placeholder);
      missingHeadings.set(line, placeholders);
      questions.push({ ...question, unreadable: true });
      continue;
    }
    const actual = questionOptions(item, question.optionLabels);
    const ambiguous = question.optionCount === undefined && !matchesOptionLabels(actual, question.optionLabels) &&
      (new Set(actual.displayed).size !== actual.displayed.length || actual.displayed.some(label => !question.optionLabels.includes(label)));
    questions.push({ ...question, unreadable: question.unreadable || ambiguous, expectedOptionLabels: question.expectedOptionLabels.length >= question.optionLabels.length
      ? question.expectedOptionLabels : question.optionLabels });
  }
  const transcription = missingHeadings.size ? [
    ...lines.flatMap((line, index) => [...(missingHeadings.get(index) || []), line]),
    ...(missingHeadings.get(lines.length) || []), source.answerKey,
  ].join("\n").trim() : page.transcription;
  return { ...page, transcription, questions, pageNumber: page.pageNumber ?? printedPageNumber(page.transcription) };
}

const printedPageLine = /^[ \t]*\(?(?:page|trang)[ \t]+(\d{1,4})(?:[ \t]*(?:\/|of)[ \t]*\d{1,4})?\)?[ \t]*$/gimu;

function printedPageNumber(text: string): number | undefined {
  const matches = [...text.matchAll(printedPageLine)];
  const numbers = new Set(matches.map(match => Number(match[1])));
  if (numbers.size === 1) return [...numbers][0];
}

function orderExamPages<T>(pages: T[], details: (page: T) => { pageNumber?: number; questionNumbers: number[] }) {
  const entries = pages.map(page => ({ page, ...details(page) }));
  const pageNumbers = entries.map(entry => entry.pageNumber);
  if (pageNumbers.every(number => number !== undefined) && new Set(pageNumbers).size === entries.length) {
    return entries.sort((a, b) => a.pageNumber! - b.pageNumber!).map(entry => entry.page);
  }
  if (entries.some(({ questionNumbers }) => !questionNumbers.length ||
      questionNumbers.some((number, index) => index > 0 && number <= questionNumbers[index - 1]))) return pages;
  entries.sort((a, b) => a.questionNumbers[0] - b.questionNumbers[0]);
  const overlaps = entries.some((entry, index) => index > 0 && entries[index - 1].questionNumbers.at(-1)! >= entry.questionNumbers[0]);
  return overlaps ? pages : entries.map(entry => entry.page);
}

const readQuestionNumbers = (labels: string[]) => labels.map(label => Number(label.match(/\d+/u)?.[0])).filter(Number.isFinite);

function nextSectionInstructions(transcription: string, current: string) {
  const sections = transcription.split(/\r?\n/u).filter(line => /(?:Phần|Section|Part|mỗi câu hỏi|chỉ chọn|đúng sai|trả lời ngắn)/iu.test(line));
  return sections.length ? sections.join("\n").slice(-2_000) : current;
}

/** The independent visual inventory must agree with the reconciled transcript,
 * including occurrences: sets would hide invented duplicate questions. */
export function parseExamImagePageReview(value: unknown): VerifiedExamImagePage {
  const result = pageSchema.safeParse(value);
  if (!result.success) {
    const fields = result.error.issues.slice(0, 5).map(issue => issue.path.join(".") || "response").join(", ");
    throw new ExamImagePageReviewError("Image review did not return complete question coverage. Please retry the import.", `These JSON fields were missing or invalid: ${fields}.`);
  }
  let page = result.data;
  if (/^\s*\[(?:Note\b|Bottom sheet\b)/imu.test(page.transcription)) {
    throw new ExamImagePageReviewError("Image review included commentary in the exam text. Please retry the import.", "Remove bracketed commentary about the photo or other sheets from the transcription.");
  }
  let source = splitExamAnswerKeys(page.transcription);
  const verifiedHeadings = page.questions.some(question => question.optionCount !== undefined) ? page.questions : undefined;
  let inventory = inventoryNumberedQuestions(source.questionText, page.questions.length > 0, verifiedHeadings) || [];
  const cleaned = discardExtraChoices(page, inventory, source);
  if (cleaned !== page) {
    page = cleaned;
    source = splitExamAnswerKeys(page.transcription);
    inventory = inventoryNumberedQuestions(source.questionText, page.questions.length > 0, verifiedHeadings) || [];
  }
  const coverageError = "Image review question/option coverage does not match the transcription. Please retry the import.";
  if (inventory.length !== page.questions.length) {
    throw new ExamImagePageReviewError(coverageError, `The transcript had ${inventory.length} recognizable numbered headings and the inventory had ${page.questions.length}. Put each printed heading on its own line and verify every occurrence against the image.`, retainPartialPage(page, inventory, source));
  }
  for (const [index, item] of inventory.entries()) {
    const question = page.questions[index];
    if (normalizeExamLabel(item.label) !== normalizeExamLabel(question.label)) {
      throw new ExamImagePageReviewError(coverageError, `The heading at position ${index + 1} disagreed with its inventory label. Verify the exact printed label and reading order.`);
    }
    const actual = questionOptions(item, question.optionLabels);
    if (question.optionCount === undefined && !matchesOptionLabels(actual, question.optionLabels)) {
      throw new ExamImagePageReviewError(coverageError, `For numbered heading ${index + 1} in reading order, the transcript had choice labels [${actual.displayed.join(", ")}] and the inventory had [${question.optionLabels.join(", ")}]. Check the original image and put each visible choice on its own line.`, retainPartialPage(page, inventory, source));
    }
  }
  const prefix = inventory[0]?.context;
  if (page.leadingOptionCount === undefined && prefix !== undefined && JSON.stringify(optionsIn(prefix)) !== JSON.stringify(page.leadingOptionLabels)) {
    throw new ExamImagePageReviewError("Image review omitted page-continuation choices. Please retry the import.", "The labels before the first question heading disagreed with leadingOptionLabels. Check which choices visibly continue the previous page.");
  }
  return page;
}

/** Join only verified source text; metadata and page boundaries remain separate.
 * A single newline allows a stem or option to continue onto the next page. */
export function joinVerifiedExamImagePages(pages: VerifiedExamImagePage[]) {
  const coverage = pages.flatMap(page => page.questions);
  const text = pages.map(page => page.transcription.replace(printedPageLine, "").trim()).join("\n");
  // Unnumbered exams retain their existing line-inventory parser after visual
  // reconciliation; never fabricate printed question numbers.
  if (!coverage.length) return { text, sourceChecks: undefined, pages };
  const { questionText } = splitExamAnswerKeys(text);
  const verifiedHeadings = coverage.some(question => question.optionCount !== undefined) ? coverage : undefined;
  const inventory = inventoryNumberedQuestions(questionText, true, verifiedHeadings);
  if (!inventory || inventory.length !== coverage.length || inventory.some((item, index) =>
    normalizeExamLabel(item.label) !== normalizeExamLabel(coverage[index].label))) {
    throw new QuizImportError("The verified image pages could not be joined without losing question boundaries. Please retry in page order.");
  }
  // Consecutive page numbers must not overlap or skip inside an uninterrupted
  // numbered section. A restart at 1 is a legitimate new exam/section.
  // Never remove repeated text or labels automatically.
  const numbers = coverage.map(item => Number(item.label.match(/\d+/u)?.[0]));
  const sequenceIssue = numbers.some((number, index) => index > 0 && number !== 1 && number !== numbers[index - 1] + 1);
  const continuedOptions = new Map<number, number>();
  let priorQuestion = -1;
  for (const page of pages) {
    const leadingCount = page.leadingOptionCount ?? page.leadingOptionLabels.length;
    if (priorQuestion >= 0 && leadingCount) continuedOptions.set(priorQuestion, (continuedOptions.get(priorQuestion) ?? 0) + leadingCount);
    priorQuestion += page.questions.length;
  }
  const sourceChecks: ImportSourceCheck[] = coverage.map((question, index) => {
    const actual = questionOptions(inventory[index], question.expectedOptionLabels.length ? question.expectedOptionLabels : question.optionLabels);
    const expected = question.expectedOptionLabels;
    const visibleCount = question.optionCount === undefined ? actual.displayed.length : question.optionCount + (continuedOptions.get(index) ?? 0);
    const expectedCount = question.optionCount === undefined ? expected.length : question.expectedOptionCount;
    const choicesMatch = question.optionCount === undefined ? matchesOptionLabels(actual, expected) : visibleCount === expectedCount;
    let reason: string | undefined;
    let fillMissingSource = false;
    if (sequenceIssue) reason = "The photographed question numbering has a gap or overlap. Confirm source coverage before scoring.";
    if (question.unreadable || /\[(?:unreadable|unresolved)\b/iu.test(inventory[index].text)) {
      reason = "Essential source text is unreadable. Check the original image before scoring.";
      fillMissingSource = true;
    }
    if (expectedCount && !choicesMatch) {
      reason = "Some original answer choices are missing or out of order. Upload the continuation or review the source before scoring.";
      fillMissingSource ||= question.optionCount === undefined ? expected.some(label => !actual.displayed.includes(label)) : visibleCount < expectedCount;
    }
    if ((question.type === "multiple_choice" || question.type === "selection") && visibleCount < 2) {
      reason = "Original answer choices are missing. Upload the continuation or review the source before scoring.";
      fillMissingSource = true;
    }
    const finalPage = pages.at(-1);
    const choicesCompleteOnContinuation = !finalPage?.questions.length && continuedOptions.has(index) && Boolean(expectedCount) && choicesMatch;
    if (question.continuesOnNextPage && index === coverage.length - 1 && !choicesCompleteOnContinuation) {
      reason = "The final question continues beyond the supplied images. Upload the next page before scoring.";
      fillMissingSource = true;
    }
    const optionCount = question.type === "short_answer" || question.type === "true_false" ? undefined :
      (fillMissingSource ? expectedCount : visibleCount) || undefined;
    return { label: question.label, type: question.type === "unknown" ? undefined : question.type as QuestionType, truthStatements: question.truthStatements, optionCount, reason,
      ...(fillMissingSource ? { fillMissingSource, expectedOptionLabels: expected.length === expectedCount ? [...expected].sort() : undefined } : {}) };
  });
  return { text, sourceChecks, pages };
}

export async function prepareExamImageSource(images: string[], deps: {
  transcribe: (image: string) => Promise<string>;
  verify: (image: string, transcription: string, sectionInstructions: string, feedback?: string) => Promise<VerifiedExamImagePage>;
  inferOrder?: (evidence: ExamPageOrderEvidence[]) => Promise<number[] | undefined>;
}) {
  const drafts: { image: string; index: number; initial: string }[] = [];
  for (const [index, image] of images.entries()) {
    drafts.push({ image, index, initial: await deps.transcribe(image) });
  }
  const orderedDrafts = orderExamPages(drafts, ({ initial }) => ({
    pageNumber: printedPageNumber(initial),
    questionNumbers: readQuestionNumbers((inventoryNumberedQuestions(splitExamAnswerKeys(initial).questionText, true) || []).map(item => item.label)),
  }));
  const verifyDraft = ({ image, index, initial }: typeof drafts[number], sectionInstructions: string) =>
    deps.verify(image, initial, sectionInstructions).catch(error => {
      if (!(error instanceof ExamImagePageReviewError)) throw error;
      return deps.verify(image, initial, sectionInstructions, error.feedback).catch(retryError => {
        if (!(retryError instanceof ExamImagePageReviewError)) throw retryError;
        const partial = retryError.partialPage ?? error.partialPage;
        if (partial) return partial;
        throw new ExamImagePageReviewError(`Could not verify exam image ${index + 1}. ${retryError.message}`, retryError.feedback);
      });
    });

  const reviewed: { draft: typeof drafts[number]; page: VerifiedExamImagePage; section: string }[] = [];
  let section = "";
  for (const draft of orderedDrafts) {
    const page = await verifyDraft(draft, section);
    reviewed.push({ draft, page, section });
    section = nextSectionInstructions(page.transcription, section);
  }
  const inUploadOrder = [...reviewed].sort((a, b) => a.draft.index - b.draft.index);
  const getPageNumber = ({ draft, page }: typeof reviewed[number]) =>
    page.pageNumber ?? printedPageNumber(page.transcription) ?? printedPageNumber(draft.initial);
  let ordered = orderExamPages(inUploadOrder, entry => ({
    pageNumber: getPageNumber(entry),
    questionNumbers: readQuestionNumbers(entry.page.questions.map(question => question.label)),
  }));
  if (ordered === inUploadOrder && reviewed.length > 1 && deps.inferOrder) {
    const proposal = await deps.inferOrder(inUploadOrder.map(entry => ({
      imageNumber: entry.draft.index + 1,
      pageNumber: getPageNumber(entry),
      questionLabels: entry.page.questions.map(question => question.label),
      leadingOptionLabels: entry.page.leadingOptionLabels,
      lastQuestionContinues: entry.page.questions.at(-1)?.continuesOnNextPage ?? false,
      openingText: entry.page.transcription.slice(0, 1_000),
      closingText: entry.page.transcription.slice(-1_000),
    }))).catch(() => undefined);
    if (proposal?.length === reviewed.length && new Set(proposal).size === reviewed.length &&
        proposal.every(number => Number.isInteger(number) && number >= 1 && number <= reviewed.length)) {
      const proposed = proposal.map(number => inUploadOrder[number - 1]);
      const known = proposed.map(getPageNumber).filter(number => number !== undefined);
      if (new Set(known).size !== known.length || known.every((number, index) => index === 0 || number > known[index - 1])) ordered = proposed;
    }
  }
  const pages: VerifiedExamImagePage[] = [];
  section = "";
  for (const entry of ordered) {
    const page = entry.section === section ? entry.page : await verifyDraft(entry.draft, section);
    pages.push(page);
    section = nextSectionInstructions(page.transcription, section);
  }
  return { ...joinVerifiedExamImagePages(pages), orderedImages: ordered.map(entry => entry.draft.image) };
}
