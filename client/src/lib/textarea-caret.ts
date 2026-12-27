const textLayoutProperties = [
  "font-family", "font-size", "font-style", "font-weight", "font-stretch", "font-variant",
  "font-feature-settings", "font-kerning", "font-variation-settings",
  "line-height", "letter-spacing", "word-spacing", "tab-size", "text-indent", "text-align",
  "text-transform", "direction", "unicode-bidi", "white-space", "overflow-wrap", "word-break",
  "padding-top", "padding-right", "padding-bottom", "padding-left",
];

const wordSegmenter = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter(undefined, { granularity: "word" })
  : undefined;

function currentWordStart(value: string, caretIndex: number) {
  const beforeCaret = value.slice(0, caretIndex);
  const lineStart = beforeCaret.lastIndexOf("\n") + 1;
  const line = beforeCaret.slice(lineStart);
  if (!wordSegmenter) return lineStart + Math.max(0, line.search(/\S+\s*$/u));

  const segments = wordSegmenter.segment(line);
  for (let end = line.length; end > 0;) {
    const segment = segments.containing(end - 1);
    if (!segment) break;
    if (segment.isWordLike) return lineStart + segment.index;
    end = segment.index;
  }
  return lineStart;
}

export function getTextareaWordPosition(input: HTMLTextAreaElement) {
  const { ownerDocument, selectionDirection, selectionStart, selectionEnd, value } = input;
  const caretIndex = selectionDirection === "backward" ? selectionStart : selectionEnd;
  const wordStart = currentWordStart(value, caretIndex);
  const computed = getComputedStyle(input);
  const mirror = ownerDocument.createElement("div");
  for (const property of textLayoutProperties) {
    mirror.style.setProperty(property, computed.getPropertyValue(property));
  }
  Object.assign(mirror.style, {
    position: "fixed",
    inset: "0 auto auto 0",
    visibility: "hidden",
    pointerEvents: "none",
    boxSizing: "border-box",
    width: `${input.clientWidth}px`,
  });

  // Keep the remaining text in the mirror so words wrap at the same positions.
  const suffix = ownerDocument.createTextNode(value.slice(wordStart) || "\u200b");
  mirror.append(value.slice(0, wordStart), suffix);
  ownerDocument.body.append(mirror);

  try {
    const range = ownerDocument.createRange();
    range.setStart(suffix, 0);
    range.collapse(true);
    const caret = range.getBoundingClientRect();
    const origin = mirror.getBoundingClientRect();
    const bounds = input.getBoundingClientRect();
    const left = bounds.left + input.clientLeft;
    const top = bounds.top + input.clientTop;
    return {
      x: left + Math.min(input.clientWidth, Math.max(0, caret.left - origin.left - input.scrollLeft)),
      y: top + Math.min(input.clientHeight, Math.max(0, caret.top + caret.height / 2 - origin.top - input.scrollTop)),
    };
  } finally {
    mirror.remove();
  }
}
