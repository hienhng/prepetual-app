import { mathChartDataSchema, type MathChartData, type PythonMathChart } from "@shared/math-chart";

type ChartResult = { data: MathChartData } | { error: "invalid" | "unavailable" };
type FinishChart = (result: ChartResult) => void;
const pending = new Map<number, FinishChart>();
let chartWorker: Worker | undefined;
let nextId = 0;

function stopWorker() {
  chartWorker?.terminate();
  chartWorker = undefined;
  for (const finish of pending.values()) finish({ error: "unavailable" });
}

function getWorker() {
  if (chartWorker) return chartWorker;
  const worker = new Worker(new URL("./math-chart-worker.ts", import.meta.url), { type: "module" });
  worker.addEventListener("message", ({ data }: MessageEvent<{ id: number; data?: string; error?: "invalid" | "unavailable" }>) => {
    const finish = pending.get(data.id);
    if (!finish) return;
    if (data.error) {
      finish({ error: data.error });
      return;
    }
    try {
      const parsed = mathChartDataSchema.safeParse(JSON.parse(data.data ?? ""));
      finish(parsed.success ? { data: parsed.data } : { error: "invalid" });
    } catch {
      finish({ error: "invalid" });
    }
  });
  worker.addEventListener("error", stopWorker);
  worker.addEventListener("messageerror", stopWorker);
  chartWorker = worker;
  return worker;
}

export function computeMathChart(spec: PythonMathChart): Promise<ChartResult> {
  return new Promise(resolve => {
    const id = nextId++;
    const timeout = window.setTimeout(stopWorker, 30_000);
    const finish: FinishChart = result => {
      window.clearTimeout(timeout);
      pending.delete(id);
      resolve(result);
    };
    pending.set(id, finish);
    try {
      getWorker().postMessage({ id, spec });
    } catch {
      finish({ error: "unavailable" });
    }
  });
}
