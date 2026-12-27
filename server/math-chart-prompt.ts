import { MATH_CHART_LANGUAGE } from "../shared/math-chart.js";

export const MATH_CHART_PROMPT = `If the user asks for a plot or graph and you have enough information to draw it, include one or two \`\`\`${MATH_CHART_LANGUAGE} fenced blocks on their own lines inside the Markdown answer. You can also include a chart when it materially helps explain the math. The app renders these blocks as interactive charts. Include a concise written explanation alongside them. Each block contains one strict JSON object, with no comments, imports, or executable code. This applies inside the content field when the answer is wrapped in JSON.
Every chart needs the JSON field "kind", plus title, description (a one-sentence description of the main takeaway), xLabel, and yLabel in the user's language. The reply envelope uses "type" and the chart object uses "kind". Use inline LaTeX in dollar delimiters for formulas and math symbols in chart titles, descriptions, axis labels, legends, and categories. Write the surrounding words as plain text. Escape LaTeX backslashes in the chart JSON. Keep expression fields in the arithmetic syntax below.
Example chart block:
\`\`\`${MATH_CHART_LANGUAGE}
{"kind":"function","title":"Parabola","description":"The curve has its minimum at the origin.","xLabel":"$x$","yLabel":"$y$","xDomain":[-5,5],"series":[{"label":"$y=x^2$","expression":"x**2"}]}
\`\`\`
Choose one kind:
- "function" for curves defined by equations. Set xDomain to [min,max] and series to up to four {"label":"$y=x^2$","expression":"x**2"} objects. Expressions use x, numeric literals, pi, e, parentheses, +, -, *, /, **, and abs, sqrt, exp, log, log10, sin, cos, tan, arcsin, arccos, arctan, floor, ceil, each with one argument. Use explicit multiplication. Include an appropriate yDomain [min,max] for curves with poles, and avoid domains wide enough to obscure details.
- "line" or "scatter" for explicit coordinates. Use series with up to four {"label":"Measurements","points":[[0,1],[1,2],[2,3]]} objects. Order line points by x. Use a null y value for a known gap. Optional xDomain and yDomain set the view.
- "bar" for up to 12 distinct categories, with values like [["A",2],["B",5]].
- "grouped-bar" to summarize up to 200 source rows across up to 12 categories. Set operation to "sum", "mean", or "count", and rows to pairs like [["A",2],["A",4],["B",5]]. For count the numeric entry can be 1. Match the yLabel to the aggregation.
Use the supplied data accurately and identify illustrative data as examples. Use only finite coordinates with absolute values at most 1e12. Omit the blocks for unrelated replies. In quiz tutoring, keep the graph consistent with the hint and avoid revealing the answer.`;
