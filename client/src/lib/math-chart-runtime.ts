import { mathChartDataSchema, type MathChartData, type MathChartSpec } from "@shared/math-chart";

type Expression = (x: number) => number;
type Operator = {
  precedence: number;
  apply: (left: number, right: number) => number;
  rightAssociative?: boolean;
};

const operators = new Map<string, Operator>([
  ["+", { precedence: 1, apply: (left, right) => left + right }],
  ["-", { precedence: 1, apply: (left, right) => left - right }],
  ["*", { precedence: 2, apply: (left, right) => left * right }],
  ["/", { precedence: 2, apply: (left, right) => left / right }],
  ["**", { precedence: 3, apply: Math.pow, rightAssociative: true }],
]);

const functions = new Map<string, (value: number) => number>([
  ["abs", Math.abs], ["sqrt", Math.sqrt], ["exp", Math.exp], ["log", Math.log], ["log10", Math.log10],
  ["sin", Math.sin], ["cos", Math.cos], ["tan", Math.tan], ["arcsin", Math.asin], ["arccos", Math.acos],
  ["arctan", Math.atan], ["floor", Math.floor], ["ceil", Math.ceil],
]);
const sampleIntervals = 400;

function compileExpression(source: string): Expression {
  // Keep unrecognized characters as tokens so the parser can reject them.
  const tokens = source.replace(/\^/g, "**").match(/\s+|\*\*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_]\w*|./gs)
    ?.filter(token => token.trim()) ?? [];
  let position = 0;

  function expect(token: string) {
    if (tokens[position++] !== token) throw new Error(`Expected ${token} in chart expression`);
  }

  function readOperand(): Expression {
    const token = tokens[position++];
    if (token === "+" || token === "-") {
      // Match the saved Python syntax, where -x**2 means -(x**2) and x**-2 is valid.
      const operand = readExpression(3);
      return x => token === "-" ? -operand(x) : operand(x);
    }
    if (token === "(") {
      const inner = readExpression();
      expect(")");
      return inner;
    }
    if (token === "x") return x => x;
    if (token === "pi") return () => Math.PI;
    if (token === "e") return () => Math.E;
    const numeric = Number(token);
    if (Number.isFinite(numeric)) return () => numeric;

    const apply = functions.get(token);
    if (!apply) throw new Error("Unsupported chart expression");
    expect("(");
    const argument = readExpression();
    expect(")");
    return x => apply(argument(x));
  }

  function readExpression(minPrecedence = 1): Expression {
    let left = readOperand();
    let operator = operators.get(tokens[position]);
    while (operator && operator.precedence >= minPrecedence) {
      position++;
      const { apply, precedence, rightAssociative } = operator;
      const right = readExpression(rightAssociative ? precedence : precedence + 1);
      const previous = left;
      left = x => apply(previous(x), right(x));
      operator = operators.get(tokens[position]);
    }
    return left;
  }

  const expression = readExpression();
  if (position !== tokens.length) throw new Error("Unexpected token in chart expression");
  return expression;
}

function sampleFunctions(spec: Extract<MathChartSpec, { kind: "function" }>): MathChartData {
  const [min, max] = spec.xDomain;
  const step = (max - min) / sampleIntervals;
  const yDomain = spec.yDomain;
  return {
    ...spec,
    kind: "line",
    series: spec.series.map(({ label, expression }) => {
      const evaluate = compileExpression(expression);
      let previousY = NaN;
      const points = Array.from({ length: sampleIntervals + 1 }, (_, index): [number, number | null] => {
        const x = index === sampleIntervals ? max : min + index * step;
        const y = evaluate(x);
        // Break the path when consecutive samples jump across a bounded y view.
        const crossesView = yDomain && (
          (previousY < yDomain[0] && y > yDomain[1]) || (previousY > yDomain[1] && y < yDomain[0])
        );
        previousY = y;
        return [x, Math.abs(y) <= 1e12 && !crossesView ? y : null];
      });
      return { label, points };
    }),
  };
}

function groupBars(spec: Extract<MathChartSpec, { kind: "grouped-bar" }>): MathChartData {
  const { rows, operation, ...info } = spec;
  const groups = new Map<string, { sum: number; count: number }>();
  for (const [category, value] of rows) {
    const group = groups.get(category) ?? { sum: 0, count: 0 };
    group.sum += value;
    group.count++;
    groups.set(category, group);
  }
  const values = Array.from(groups, ([category, { sum, count }]): [string, number] => [
    category, operation === "count" ? count : operation === "mean" ? sum / count : sum,
  ]);
  return { ...info, kind: "bar", values };
}

export function computeMathChart(spec: MathChartSpec): MathChartData | undefined {
  if (spec.kind !== "function" && spec.kind !== "grouped-bar") return spec;
  try {
    const result = mathChartDataSchema.safeParse(spec.kind === "function" ? sampleFunctions(spec) : groupBars(spec));
    return result.success ? result.data : undefined;
  } catch {
    return undefined;
  }
}
