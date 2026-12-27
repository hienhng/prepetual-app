import { sourceChoiceMarkers } from "./import-source.js";

export const ANSWER_FORMATTING_TRANSCRIPTION = "Preserve a visibly bold choice as **bold** and a highlighted or hand-circled choice as ==marked== around exactly the visible marked label or full choice text (for example, ==C==. Choice text). Apply this only to choices visibly distinguished from the other choices of that question. A circle printed around every choice label is ordinary layout. Never infer a mark from which choice seems correct. Leave uncertain marks unmarked.";

export function markAnswerFormatting(text: string, delimiter: "**" | "=="): string {
  return text.replace(/[^\r\n]+/gu, line => line.replace(/^(\s*)(\S(?:.*\S)?)(\s*)$/u,
    (_, leading, content, trailing) => `${leading}${delimiter}${content}${delimiter}${trailing}`));
}

export function readAnswerFormatting(source: string) {
  let text = "";
  let offset = 0;
  const ranges: { start: number; end: number; kind: "bold" | "highlight"; sourceStart: number; sourceEnd: number; delimiter: string }[] = [];
  for (const match of source.matchAll(/(?<!\\)\*\*(?=\S)([^\r\n]+?)(?<=\S)\*\*|(?<![\\\p{L}\p{N}])__(?=\S)([^\r\n]+?)(?<=\S)__|(?<![\\\p{L}\p{N}])==(?=\S)([^\r\n]+?)(?<=\S)==/gu)) {
    text += source.slice(offset, match.index);
    const start = text.length;
    text += match[1] ?? match[2] ?? match[3];
    offset = match.index + match[0].length;
    ranges.push({ start, end: text.length, kind: match[3] ? "highlight" : "bold",
      sourceStart: match.index, sourceEnd: offset, delimiter: match[0].slice(0, 2) });
  }
  return { text: text + source.slice(offset), ranges };
}

/** Remove spans measured in the plain transcript while retaining the source
 * formatting around any text that remains. Spans are disjoint and in order. */
export function removeFormattedTextSpans(source: string, spans: { start: number; end: number }[]): string {
  const { text, ranges } = readAnswerFormatting(source);
  const locate = (offset: number) => {
    let shift = 0;
    for (const range of ranges) {
      if (offset <= range.start) break;
      if (offset < range.end) return { index: range.sourceStart + range.delimiter.length + offset - range.start, delimiter: range.delimiter };
      shift = range.sourceEnd - range.end;
    }
    return { index: offset + shift, delimiter: "" };
  };
  let output = "";
  let previous = 0;
  for (const { start, end } of [...spans, { start: text.length, end: text.length }]) {
    if (start > previous) {
      const from = locate(previous);
      const to = locate(start);
      let kept = source.slice(from.index, to.index);
      if (kept.trim()) {
        if (from.delimiter) kept = kept.replace(/^\s*/u, space => space + from.delimiter);
        if (to.delimiter) kept = kept.replace(/\s*$/u, space => to.delimiter + space);
      }
      output += kept;
    }
    previous = end;
  }
  return output;
}

export function findFormattedChoice(
  itemText: string, offset: number, ranges: ReturnType<typeof readAnswerFormatting>["ranges"], options: string[],
): string | undefined {
  if (options.length < 2) return;
  const choices = sourceChoiceMarkers(itemText, options.map((_, index) => String.fromCharCode(65 + index)));
  if (choices.length !== options.length || new Set(choices.map(choice => choice.label)).size !== choices.length) return;
  const local = ranges.filter(range => range.end > offset && range.start < offset + itemText.length);
  const marked = (index: number, kind: "bold" | "highlight") => local.some(range =>
    range.kind === kind && range.start <= offset + index && range.end > offset + index);
  const normalize = (text: string) => text.trim().replace(/\s+/gu, " ");
  const matched = choices.flatMap((choice, index) => {
    const text = itemText.slice(choice.end, choices[index + 1]?.start ?? itemText.length);
    const option = options.filter(option => normalize(option) === normalize(text));
    if (option.length !== 1) return [];
    const labelOffset = itemText.slice(choice.start, choice.end).search(/[A-H]/iu);
    const characters = [...text.matchAll(/[^\s\p{P}]/gu)];
    const labelMarked = (kind: "bold" | "highlight") => labelOffset >= 0 && marked(choice.start + labelOffset, kind);
    const textMarked = (kind: "bold" | "highlight") => characters.length > 0 && characters.every(character => marked(choice.end + character.index, kind));
    return [{ option: option[0], marks: [labelMarked("bold"), textMarked("bold"), labelMarked("highlight"), textMarked("highlight")] }];
  });
  if (matched.length !== options.length || new Set(matched.map(choice => choice.option)).size !== options.length) return;
  const distinct = new Set<string>();
  for (let index = 0; index < matched[0].marks.length; index++) {
    const markedChoices = matched.filter(choice => choice.marks[index]);
    if (markedChoices.length === 1) distinct.add(markedChoices[0].option);
    else if (markedChoices.length > 1 && markedChoices.length < options.length) return;
  }
  if (distinct.size === 1) return [...distinct][0];
}
