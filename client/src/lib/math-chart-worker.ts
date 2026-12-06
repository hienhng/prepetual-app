import { mathChartSpecSchema } from "@shared/math-chart";
import chartProgram from "./math-chart.py?raw";

type PythonRuntime = {
  globals: { set: (name: string, value: string) => void; delete: (name: string) => void };
  loadPackage: (name: string) => Promise<void>;
  runPython: (program: string) => unknown;
};

const pyodideURL = "https://cdn.jsdelivr.net/pyodide/v0.29.1/full/pyodide.mjs";
let runtime: Promise<PythonRuntime> | undefined;

async function loadRuntime() {
  const { loadPyodide } = await import(/* @vite-ignore */ pyodideURL) as {
    loadPyodide: () => Promise<PythonRuntime>;
  };
  const pyodide = await loadPyodide();
  pyodide.runPython(chartProgram);
  return pyodide;
}

self.addEventListener("message", async (event: MessageEvent<{ id: number; spec: unknown }>) => {
  const { id, spec } = event.data;
  const parsed = mathChartSpecSchema.safeParse(spec);
  if (!parsed.success || (parsed.data.kind !== "function" && parsed.data.kind !== "grouped-bar")) {
    self.postMessage({ id, error: "invalid" });
    return;
  }

  let pyodide: PythonRuntime;
  try {
    runtime ??= loadRuntime().catch(error => {
      runtime = undefined;
      throw error;
    });
    pyodide = await runtime;
    await pyodide.loadPackage(parsed.data.kind === "function" ? "numpy" : "pandas");
  } catch {
    self.postMessage({ id, error: "unavailable" });
    return;
  }

  try {
    pyodide.globals.set("chart_spec_json", JSON.stringify(parsed.data));
    const data = pyodide.runPython("compute_chart(chart_spec_json)");
    self.postMessage({ id, data });
  } catch {
    self.postMessage({ id, error: "invalid" });
  } finally {
    pyodide.globals.delete("chart_spec_json");
  }
});
