const tableSeparator = /^(?=[^\r\n]*\|)[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/u;

function pipeRowWidth(line: string) {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return 0;
  const pipes = [...trimmed.matchAll(/\\.|(\|)/gu)].filter(match => match[1]);
  return pipes.at(-1)?.index === trimmed.length - 1 ? pipes.length - 1 : 0;
}

/** Transcriptions may preserve a rectangular pipe table without its Markdown
 * separator. Add the separator for display without changing the saved source. */
export function quizTableMarkdown(content: string): string | null {
  if (!content.includes("|")) return null;
  const lines = content.split(/\r?\n/u);
  const output: string[] = [];
  let hasTable = false;
  let fence = "";

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const fenceMarker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (fence || fenceMarker) {
      if (!fence && fenceMarker) fence = fenceMarker[1];
      else if (fenceMarker?.[1].startsWith(fence) && !fenceMarker[2].trim()) fence = "";
      output.push(line);
      continue;
    }

    const nextLine = lines[index + 1] || "";
    const standard = line.includes("|") && tableSeparator.test(nextLine);
    const width = pipeRowWidth(line);
    if (!standard && (width < 2 || !pipeRowWidth(nextLine))) {
      output.push(line);
      continue;
    }

    let end = index + 2;
    while (end < lines.length && (standard ? lines[end].includes("|") : pipeRowWidth(lines[end]) > 0)) end++;
    const rows = lines.slice(index, end);
    const inferred = !standard && rows.every(row => pipeRowWidth(row) === width && !tableSeparator.test(row));
    if (standard || inferred) {
      hasTable = true;
      if (output.at(-1)?.trim()) output.push("");
      if (inferred) rows.splice(1, 0, `| ${Array.from({ length: width }, () => "---").join(" | ")} |`);
      if (lines[end]?.trim()) rows.push("");
    }
    output.push(...rows);
    index = end - 1;
  }

  return hasTable ? output.join("\n") : null;
}
