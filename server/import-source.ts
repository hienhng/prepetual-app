import type { Question, QuestionType } from "../shared/schema.js";
import { randomUUID } from "node:crypto";

export type SourceItem = {
  id: string;
  label: string;
  text: string;
  context: string;
  originalText?: string;
  sourceOffset?: number;
  headingOffset?: number;
  answerKey?: string;
  reviewReason?: string;
};

export const normalizeExamLabel = (label: string) => label.toLocaleLowerCase().replace(/[\s.():：]/gu, "");

type SourceChoiceMarker = { label: string; start: number; end: number; attached: boolean };

export function sourceChoiceOrder(text: string, markers: SourceChoiceMarker[]): number[] | null {
  if (markers.length < 2) return null;
  const indexes = markers.map((_, index) => index);
  const followsLabels = (order: number[]) => order.every((markerIndex, index) =>
    markers[markerIndex].label === String.fromCharCode(65 + index));
  if (followsLabels(indexes)) return indexes;

  // A column layout read across rows may look like A, C / B, D.
  // Only reorder a complete rectangular grid whose labels agree with its columns.
  const rowsByLine = new Map<number, number[]>();
  for (const [index, marker] of markers.entries()) {
    const lineStart = text.lastIndexOf("\n", marker.end - 1);
    const row = rowsByLine.get(lineStart) ?? [];
    row.push(index);
    rowsByLine.set(lineStart, row);
  }
  const rows = [...rowsByLine.values()];
  const columns = rows[0].length;
  if (rows.length < 2 || columns < 2 || rows.some(row => row.length !== columns)) return null;
  const columnOrder = rows[0].flatMap((_, column) => rows.map(row => row[column]));
  return followsLabels(columnOrder) ? columnOrder : null;
}

export function sourceChoiceMarkers(text: string, verifiedLabels?: string[]) {
  const markers = Array.from(text.matchAll(/(?:^|\s)(?:\(([A-Ha-h])\)|([A-Ha-h])[).:：])[ \t]*|(?<=[\p{L}\p{N}\p{M}][.!?;]|[\p{Ll}\p{N}\p{M}])(?:([B-H])[).:：]|([b-h])\))[ \t]+(?=\S)|(?<=[\p{L}\p{N}\p{M}][.!?;])([b-h])[.:：][ \t]+(?=\S)/gu), match => {
    const letter = match[1] || match[2] || match[3] || match[4] || match[5];
    const start = match.index!;
    const tokenStart = start + match[0].search(/\S/u);
    const lineStart = text.lastIndexOf("\n", tokenStart - 1) + 1;
    const linePrefix = text.slice(lineStart, tokenStart);
    const lower = letter === letter.toLowerCase();
    return {
      label: letter.toUpperCase(),
      lower,
      notation: match[0].trim().replace(letter, ""),
      lineLeading: !linePrefix.trim(),
      parentheticalEnding: lower && Boolean(match[4]) && linePrefix.lastIndexOf("(") > linePrefix.lastIndexOf(")"),
      start,
      end: start + match[0].length,
      attached: Boolean(match[3] || match[4] || match[5]),
    };
  });
  const firstChoice = markers.findIndex(marker => marker.lineLeading && marker.label === "A");
  // Inline references and abbreviations in a stem can look like options.
  // A separate line beginning with A gives them a clear boundary.
  let choices = markers;
  if (firstChoice > 0) {
    const before = markers.slice(0, firstChoice);
    const confirmed = markers.slice(firstChoice);
    const remainingLabels = new Set(confirmed.map(marker => marker.label));
    const groupedStatements = confirmed[0].lower && before.every(marker => marker.lower);
    if (before.every(marker => !marker.lineLeading) && (groupedStatements || before.every(marker => !remainingLabels.has(marker.label)))) {
      choices = confirmed;
    }
  }
  const regular = choices.filter(marker => !marker.attached);
  const attached = choices.filter(marker => marker.attached &&
    (!marker.lower || (regular[0]?.lower && marker.notation === regular[0].notation && !marker.parentheticalEnding)));
  if (!attached.length || regular[0]?.label !== "A") return regular;
  // Flattened columns can leave choices joined like "first.B. second" or "firstB. second".
  // Require corroboration from a later regular label or a second joined label
  // so an isolated abbreviation at the end of a choice cannot add a choice.
  const corroborated = attached.length > 1 || attached[0].start < regular.at(-1)!.start;
  const joined = [...regular, ...attached].sort((left, right) => left.start - right.start);
  const actual = joined.map(marker => marker.label).sort();
  // A complete label set in an irregular order is useful evidence for layout
  // recovery, even when its geometry is not clear enough for direct parsing.
  if (corroborated && actual.every((label, index) => label === String.fromCharCode(65 + index))) return joined;
  if (verifiedLabels?.length === joined.length) {
    const verified = [...verifiedLabels].sort();
    if (actual.every((label, index) => label === verified[index] && label !== actual[index - 1])) return joined;
  }
  return regular;
}

export function sourceBlocks(text: string) {
  return text.split(/\r?\n/u).map((text, index) => ({ id: `b${index + 1}`, text }));
}

export function isSourcePageNumber(line: string) {
  return /^[ \t]*\(?(?:Page|Trang)[ \t]+\d+(?:[ \t]*(?:\/|of)[ \t]*\d+)?\)?[ \t]*$/iu.test(line);
}

/** A closing section heading belongs to the next item's context. */
export function separateFollowingSection(item: SourceItem, hasFollowingQuestion = false): SourceItem {
  if (item.reviewReason) return item;
  const text = item.text.trimEnd();
  const headings = [...text.matchAll(/\r?\n[ \t]*(?:PHẦN|SECTION|PART)[ \t]+(?:[IVXLCDM]+|\d+)(?:[.):：][^\r\n]*)?[ \t]*$/gimu)];
  // Several headings inside the same item may be the question's own subparts.
  if (headings.length !== 1) return item;
  const [heading] = headings;
  const before = text.slice(0, heading.index).trimEnd();
  const after = text.slice(heading.index! + heading[0].length);
  // Multiline introductions can move with a section heading once there is
  // evidence of a complete choice list before it and another question after it.
  if (after.trim() && (!hasFollowingQuestion || !sourceChoiceOrder(before, sourceChoiceMarkers(before)) || sourceChoiceMarkers(after).length)) return item;
  return { ...item, text: before, originalText: item.originalText || item.text };
}

export function exactSourceQuote(source: string, quote: unknown): string | null {
  if (typeof quote !== "string" || !quote.trim()) return null;
  const words = quote.trim().split(/\s+/u).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return source.match(new RegExp(words.join("\\s+"), "u"))?.[0] ?? null;
}

const choiceLabelPrefix = /^(?:\(([A-Ha-h1-8])\)|([A-Ha-h])[).:：-]|([1-8])(?:[):：-]|\.(?!\d)))\s*/u;

export function stripChoiceLabel(text: string) {
  return text.trim().replace(choiceLabelPrefix, "").replace(/^[•●▪]\s*/u, "").trim();
}

/** Keep a local answer with its own item, never in a learner-facing option. */
export function separateItemAnswer(item: SourceItem): SourceItem {
  const match = /(?:^|\n)[ \t]*(?:\*{1,2}|_{1,2})?(?:Đáp án|Answers?(?: key)?|Solution|Lời giải)[ \t]*(?:[:：][ \t]*(?:\*{1,2}|_{1,2})?|(?:\*{1,2}|_{1,2})?[ \t]*(?=\r?\n|$))/iu.exec(item.text);
  if (!match || !item.text.slice(0, match.index).trim()) return item;
  return { ...item, originalText: item.originalText || item.text, text: item.text.slice(0, match.index).trim(), answerKey: item.text.slice(match.index).trim() };
}

export function binaryTruthOptions(options?: string[]): boolean {
  const labels = options?.map(option => option.trim().toLowerCase().replace(/[.!]$/u, ""));
  return labels?.length === 2 && ((labels.includes("true") && labels.includes("false")) || (labels.includes("đúng") && labels.includes("sai"))) || false;
}

/** Recognize an explicit per-statement truth key only when EVERY statement is
 * covered without contradictory labels. Ambiguous keys stay with the model. */
export function readTruthStatementKey(answerKey: string | undefined, optionCount: number): number[] | null {
  if (!answerKey || optionCount < 2) return null;
  const verdicts = new Map<number, boolean>();
  const rows = answerKey.replace(/[*_]/gu, "");
  const groups = rows.matchAll(/\b([A-H](?:[ \t]*(?:,|;|và|and|&)[ \t]*[A-H])*)[ \t]*(?:[:=–-][ \t]*)?(đúng|sai|true|false)\b/giu);
  for (const group of groups) {
    const correct = /^(đúng|true)$/iu.test(group[2]);
    for (const label of group[1].toUpperCase().match(/\b[A-H]\b/gu) || []) {
      const index = label.charCodeAt(0) - 65;
      if (index >= optionCount || verdicts.has(index) && verdicts.get(index) !== correct) return null;
      verdicts.set(index, correct);
    }
  }
  return verdicts.size === optionCount ? Array.from({ length: optionCount }, (_, i) => i).filter(i => verdicts.get(i)) : null;
}

type SourceSlice = { line: number; start: number; end: number };
type SourceField = { text: string; first: SourceSlice; last: SourceSlice };

function endsBefore(left: SourceSlice, right: SourceSlice) {
  return left.line < right.line || (left.line === right.line && left.end <= right.start);
}

function printedChoiceIndex(text: string) {
  const match = choiceLabelPrefix.exec(text);
  if (!match) return null;
  const label = (match[1] || match[2] || match[3]).toUpperCase();
  return /^[A-H]$/u.test(label) ? { scheme: "letter", index: label.charCodeAt(0) - 65 } : { scheme: "number", index: Number(label) - 1 };
}

/** References contain source block IDs, not model-authored question wording.
 * Exact quotes can subdivide a line. Every source character outside whitespace
 * must belong to one field, with no reuse. */
export function questionFromBlockReferences(raw: any, item: SourceItem, type: QuestionType): Question | null {
  if (raw?.sourceId !== item.id) return null;
  const usesSpans = raw.sourceLayout !== undefined;
  if (!usesSpans && raw.ignoredBlocks != null && !Array.isArray(raw.ignoredBlocks)) return null;
  const layout = usesSpans ? raw.sourceLayout : {
    stem: raw.stemBlockIds,
    choices: raw.optionBlockIds,
    supporting: raw.ignoredBlocks?.map((entry: any) => ({ reason: entry?.reason, refs: entry?.blockIds })),
  };
  if (!layout) return null;
  const blocks = sourceBlocks(item.text);
  const lineById = new Map(blocks.map((block, line) => [block.id, line]));
  const coverage: SourceSlice[][] = blocks.map(() => []);
  const read = (refs: unknown): SourceField | null => {
    if (!Array.isArray(refs) || !refs.length) return null;
    const slices: SourceSlice[] = [];
    let text = "";
    for (const ref of refs) {
      const line = lineById.get(typeof ref === "string" ? ref : usesSpans ? ref?.blockId : undefined);
      if (line === undefined) return null;
      const source = blocks[line].text;
      const quote = typeof ref === "string" ? source : typeof ref.quote === "string" ? ref.quote.trim() : "";
      const start = typeof ref === "string" ? 0 : source.indexOf(quote);
      if (typeof ref !== "string" && (!quote || start < 0 || source.indexOf(quote, start + 1) >= 0)) return null;
      const slice = { line, start, end: start + quote.length };
      const previous = slices.at(-1);
      if (previous && !endsBefore(previous, slice)) return null;
      const gap = previous?.line === line ? source.slice(previous.end, start) : previous ? "\n" : "";
      if (gap.trim()) return null;
      text += gap + source.slice(start, slice.end);
      slices.push(slice);
      coverage[line].push(slice);
    }
    return text.trim() ? { text: text.trim(), first: slices[0], last: slices.at(-1)! } : null;
  };
  const stem = read(layout.stem);
  if (!stem) return null;
  if (layout.choices !== undefined && !Array.isArray(layout.choices)) return null;
  const choices: SourceField[] = [];
  for (const refs of layout.choices || []) {
    const choice = read(refs);
    if (!choice || !endsBefore(stem.last, choice.first)) return null;
    choices.push(choice);
  }
  const inSourceOrder = choices.every((choice, index) => index === 0 || endsBefore(choices[index - 1].last, choice.first));
  let orderedChoices = choices;
  if (usesSpans && choices.length >= 2) {
    const labels = choices.map(choice => printedChoiceIndex(choice.text));
    const labeled = labels.flatMap((label, index) => label ? [{ ...label, choice: choices[index] }] : []);
    labeled.sort((left, right) => left.index - right.index);
    if (labeled.length === choices.length && labeled.every((label, index) => label.scheme === labeled[0].scheme && label.index === index)) {
      orderedChoices = labeled.map(label => label.choice);
    } else if (!inSourceOrder) return null;
  } else if (!inSourceOrder) {
    return null;
  }
  const options = orderedChoices.map(choice => stripChoiceLabel(choice.text));
  const localContext = layout.context === undefined ? undefined : read(layout.context);
  if (localContext === null) return null;
  // Track unverified omissions even when the model accounts for every block.
  const ignored = layout.supporting || [];
  if (!Array.isArray(ignored)) return null;
  let unverifiedOmission = false;
  for (const entry of ignored) {
    if (!["heading", "footer", "shared_context", "answer_key"].includes(entry?.reason)) return null;
    const content = read(entry.refs);
    if (!content) return null;
    if (entry.reason !== "footer" || !content.text.split(/\r?\n/u).filter(line => line.trim()).every(isSourcePageNumber)) unverifiedOmission = true;
  }
  for (const [line, slices] of coverage.entries()) {
    const text = blocks[line].text;
    let end = 0;
    for (const slice of slices.sort((left, right) => left.start - right.start)) {
      if (slice.start < end || text.slice(end, slice.start).trim()) return null;
      end = slice.end;
    }
    if (text.slice(end).trim()) return null;
  }
  if ((type === "multiple_choice" || type === "selection") && (options.length < 2 || options.some(option => !option) || new Set(options).size !== options.length)) return null;
  if (type === "short_answer" && options.length) return null;
  if (type === "true_false" && options.length && !binaryTruthOptions(options)) return null;
  const context = raw.context ? exactSourceQuote(item.context, raw.context) : "";
  if (context === null) return null;
  const question: Question = {
    id: randomUUID(), type, question: [context, localContext?.text, stem.text].filter(Boolean).join("\n\n"),
    options: type === "true_false" ? ["True", "False"] : type === "short_answer" ? undefined : options,
    correctAnswer: "",
  };
  if (unverifiedOmission) question.importReview = { sourceLabel: item.label, sourceText: item.originalText || item.text, stage: "structure", reason: "Some source blocks were classified as supporting material. Confirm that the full question and every option were retained." };
  return question;
}
