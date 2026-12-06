import { z } from "zod";

export const MATH_CHART_LANGUAGE = "math-chart";
export const MAX_MATH_CHART_CHARACTERS = 24_000;

const label = z.string().trim().min(1).max(120);
const category = label.max(40);
const coordinate = z.number().finite().min(-1e12).max(1e12);
const domain = z.tuple([coordinate, coordinate]).refine(([min, max]) => min < max);
const point = z.tuple([coordinate, coordinate.nullable()]);
const chartInfo = {
  title: label,
  description: z.string().trim().min(1).max(300),
  xLabel: label,
  yLabel: label,
};

const plotSchema = z.object({
  ...chartInfo,
  kind: z.enum(["line", "scatter"]),
  xDomain: domain.optional(),
  yDomain: domain.optional(),
  series: z.array(z.object({
    label,
    points: z.array(point).min(1).max(401).refine(points => points.some(([, y]) => y !== null)),
  })).min(1).max(4),
});

const barRow = z.tuple([category, coordinate]);
const barSchema = z.object({
  ...chartInfo,
  kind: z.literal("bar"),
  values: z.array(barRow).min(1).max(12).refine(rows => new Set(rows.map(([name]) => name)).size === rows.length),
});

export const mathChartSpecSchema = z.union([
  plotSchema,
  barSchema,
  z.object({
    ...chartInfo,
    kind: z.literal("function"),
    xDomain: domain,
    yDomain: domain.optional(),
    series: z.array(z.object({
      label,
      expression: z.string().trim().min(1).max(160),
    })).min(1).max(4),
  }),
  z.object({
    ...chartInfo,
    kind: z.literal("grouped-bar"),
    operation: z.enum(["sum", "mean", "count"]),
    rows: z.array(barRow).min(1).max(200).refine(rows => new Set(rows.map(([name]) => name)).size <= 12),
  }),
]);

export const mathChartDataSchema = z.union([
  plotSchema,
  barSchema.extend({
    values: z.array(z.tuple([category, z.number().finite()])).min(1).max(12),
  }),
]);
export type MathChartData = z.infer<typeof mathChartDataSchema>;
export type PythonMathChart = Extract<z.infer<typeof mathChartSpecSchema>, { kind: "function" | "grouped-bar" }>;

export function hasMathChartFence(content: string) {
  return /^ {0,3}(?:`{3,}|~{3,})[ \t]*math-chart(?:\s|$)/m.test(content);
}

export function parseMathChartSpec(source: string) {
  if (source.length > MAX_MATH_CHART_CHARACTERS) return undefined;
  try {
    const parsed: unknown = JSON.parse(source);
    // Some model replies use the reply envelope's "type" field for the chart too.
    const spec = parsed && typeof parsed === "object" && !("kind" in parsed) && "type" in parsed
      ? { ...parsed, kind: parsed.type }
      : parsed;
    const result = mathChartSpecSchema.safeParse(spec);
    return result.success ? result.data : undefined;
  } catch {
    return undefined;
  }
}
