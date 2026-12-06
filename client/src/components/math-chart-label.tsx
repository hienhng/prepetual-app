import katex from "katex";
import "katex/dist/katex.min.css";
import { useMemo, type ReactNode } from "react";

const inlineMath = /\\\$|\\\((.+?)\\\)|\\\[(.+?)\\\]|\$\$((?:\\.|[^\\$\n])+?)\$\$|\$(?![\s$])((?:\\.|[^\\$\n])+?)(?<!\s)\$(?![\d$])/g;

function labelParts(text: string) {
  const parts: { text: string; math?: true }[] = [];
  let end = 0;
  for (const match of text.matchAll(inlineMath)) {
    if (match.index > end) parts.push({ text: text.slice(end, match.index) });
    const formula = match[1] ?? match[2] ?? match[3] ?? match[4];
    parts.push(formula === undefined ? { text: "$" } : { text: formula, math: true });
    end = match.index + match[0].length;
  }
  if (end < text.length) parts.push({ text: text.slice(end) });
  return parts;
}

export function chartLabelText(label: string) {
  return labelParts(label).map(part => part.text).join("");
}

export function MathChartLabel({ label }: { label: string }) {
  const content = useMemo(() => labelParts(label).map(({ text, math }, index): ReactNode => {
    if (!math) return text;
    try {
      const markup = katex.renderToString(text, { trust: false });
      return <span key={index} dangerouslySetInnerHTML={{ __html: markup }} />;
    } catch {
      return text;
    }
  }), [label]);
  return <>{content}</>;
}

export function MathChartAxisLabel({ label, x, y, width }: { label: string; x: number; y: number; width: number }) {
  return (
    <foreignObject x={x} y={y} width={width} height={26}>
      <div className="math-chart-axis-label" title={chartLabelText(label)}>
        <MathChartLabel label={label} />
      </div>
    </foreignObject>
  );
}
