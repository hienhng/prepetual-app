import { scaleBand, scaleLinear, type ScaleLinear } from "d3-scale";
import { line } from "d3-shape";
import { ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { parseMathChartSpec, type MathChartData, type PythonMathChart } from "@shared/math-chart";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/language-context";
import { computeMathChart } from "@/lib/math-chart-runtime";
import { chartLabelText, MathChartAxisLabel, MathChartLabel } from "./math-chart-label";
import "./math-chart.css";

const seriesColors = ["#2563eb", "#059669", "#d97706", "#a855f7"];
const seriesDashes = [undefined, "7 4", "2 4", "10 3 2 3"];
const chartHeight = 280;
const top = 12;
const bottom = chartHeight - 54;
const left = 61;
const rightInset = 18;
const zoomIncrement = 1.4;
const maxZoomStep = 6;
const numberFormat = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 5 });

function formatValue(value: number) {
  const magnitude = Math.abs(value);
  return magnitude >= 1e6 || (magnitude > 0 && magnitude < 1e-4)
    ? value.toExponential(2)
    : numberFormat.format(value);
}

function extent(values: number[]): [number, number] {
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (min !== max) return [min, max];
  const padding = Math.abs(min) * 0.1 || 1;
  return [min - padding, max + padding];
}

function numericScale(domain: [number, number], range: [number, number], tickCount: number, nice: boolean) {
  const scale = scaleLinear().domain(domain).range(range);
  if (nice && domain[1] - domain[0] >= 1e-300) scale.nice(tickCount);
  return scale;
}

function axisTicks(scale: ScaleLinear<number, number>, tickCount: number) {
  const domain = scale.domain();
  // D3's reciprocal tick increment can overflow for subnormal domains.
  return domain[1] - domain[0] < 1e-300 ? domain : scale.ticks(tickCount);
}

function zoomAxis(scale: ScaleLinear<number, number>, anchor: number, magnification: number) {
  const [min, max] = scale.domain();
  const start = anchor + (min - anchor) / magnification;
  const end = anchor + (max - anchor) / magnification;
  // Keep the original span if floating-point rounding collapses the zoomed domain.
  if (start < end) scale.domain([start, end]);
}

function zoomAnchor(points: [number, number | null][], x: ScaleLinear<number, number>, y: ScaleLinear<number, number>): [number, number] {
  const [xMin, xMax] = x.domain();
  const [yMin, yMax] = y.domain();
  // Prefer the origin when it is visible. Anchor to a plotted point so zooming keeps data in view.
  const hasOrigin = xMin <= 0 && xMax >= 0 && yMin <= 0 && yMax >= 0;
  const targetX = hasOrigin ? 0 : xMin + (xMax - xMin) / 2;
  const targetY = hasOrigin ? 0 : yMin + (yMax - yMin) / 2;
  let anchor: [number, number] = [targetX, targetY];
  let distance = Infinity;
  for (const [px, py] of points) {
    if (py === null || px < xMin || px > xMax || py < yMin || py > yMax) continue;
    const nextDistance = ((px - targetX) / (xMax - xMin)) ** 2 + ((py - targetY) / (yMax - yMin)) ** 2;
    if (nextDistance < distance) {
      distance = nextDistance;
      anchor = [px, py];
    }
  }
  return anchor;
}

function pointInPlot(svg: SVGSVGElement, { clientX, clientY }: { clientX: number; clientY: number }) {
  const bounds = svg.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const { width, height } = svg.viewBox.baseVal;
  const x = (clientX - bounds.left) * width / bounds.width;
  const y = (clientY - bounds.top) * height / bounds.height;
  if (x >= left && x <= width - rightInset && y >= top && y <= bottom) return { x, y };
}

export default function MathChart({ source }: { source: string }) {
  const spec = useMemo(() => parseMathChartSpec(source), [source]);
  const { t } = useLanguage();
  if (!spec) return <ChartStatus>{t("mathChart.invalid")}</ChartStatus>;
  if (spec.kind === "function" || spec.kind === "grouped-bar") {
    return <ComputedChart key={source} spec={spec} />;
  }
  return <Chart key={source} data={spec} />;
}

function ChartStatus({ children }: { children: ReactNode }) {
  return <div role="status" className="my-4 rounded-xl border border-border/70 bg-muted/30 px-4 py-3 text-sm text-muted-foreground">{children}</div>;
}

function ComputedChart({ spec }: { spec: PythonMathChart }) {
  const { t } = useLanguage();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Awaited<ReturnType<typeof computeMathChart>>>();

  useEffect(() => {
    let active = true;
    void computeMathChart(spec).then(result => {
      if (active) setResult(result);
    });
    return () => { active = false; };
  }, [spec, attempt]);

  if (!result) return <ChartStatus>{t("mathChart.loading")}</ChartStatus>;
  if ("data" in result) return <Chart data={result.data} />;
  if (result.error === "invalid") return <ChartStatus>{t("mathChart.invalid")}</ChartStatus>;
  return (
    <ChartStatus>
      {t("mathChart.unavailable")}{" "}
      <button type="button" className="rounded text-primary underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => {
        setResult(undefined);
        setAttempt(attempt => attempt + 1);
      }}>{t("mathChart.retry")}</button>
    </ChartStatus>
  );
}

function Chart({ data }: { data: MathChartData }) {
  const { t } = useLanguage();
  const chartId = useId();
  const container = useRef<HTMLDivElement>(null);
  const plot = useRef<SVGSVGElement>(null);
  const currentZoomStep = useRef(0);
  const [width, setWidth] = useState(520);
  const [zoomStep, setZoomStep] = useState(0);
  const [readout, setReadout] = useState<string>();

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.floor(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const changeZoom = useCallback((step: number) => {
    const nextStep = Math.max(0, Math.min(maxZoomStep, step));
    if (nextStep === currentZoomStep.current) return false;
    currentZoomStep.current = nextStep;
    setZoomStep(nextStep);
    setReadout(undefined);
    return true;
  }, []);

  useEffect(() => {
    const svg = plot.current;
    if (!svg) return;

    const handleWheel = (event: WheelEvent) => {
      const { deltaMode, deltaX, deltaY } = event;
      if (!event.cancelable || event.ctrlKey || event.metaKey || event.shiftKey || Math.abs(deltaX) >= Math.abs(deltaY)) return;
      if (!pointInPlot(svg, event)) return;
      const sensitivity = deltaMode === WheelEvent.DOM_DELTA_LINE ? 0.3 : deltaMode === WheelEvent.DOM_DELTA_PAGE ? 1 : 0.01;
      const increment = Math.max(-1, Math.min(1, -deltaY * sensitivity));
      if (changeZoom(currentZoomStep.current + increment)) event.preventDefault();
    };

    // Use a non-passive listener so a zoom gesture does not also scroll the chat.
    svg.addEventListener("wheel", handleWheel, { passive: false });
    return () => svg.removeEventListener("wheel", handleWheel);
  }, [changeZoom]);

  const right = width - rightInset;
  const bars = data.kind === "bar" ? data.values : [];
  const series = data.kind === "bar" ? [] : data.series;
  const points = series.flatMap(item => item.points);
  const yDomain = data.kind === "bar"
    ? extent([0, ...bars.map(([, value]) => value)])
    : data.yDomain ?? extent(points.flatMap(([, value]) => value === null ? [] : [value]));
  const y = numericScale(yDomain, [bottom, top], 5, data.kind === "bar" || !data.yDomain);
  const xTickCount = Math.max(2, Math.floor((right - left) / 65));
  const xDomain: [number, number] = data.kind === "bar" ? [0, 1] : data.xDomain ?? extent(points.map(([x]) => x));
  const plotX = numericScale(xDomain, [left, right], xTickCount, data.kind !== "bar" && !data.xDomain);
  const magnification = zoomIncrement ** zoomStep;
  const zoomPercent = `${Math.round(magnification * 100)}%`;
  if (zoomStep > 0) {
    if (data.kind === "bar") {
      zoomAxis(y, 0, magnification);
    } else {
      const [anchorX, anchorY] = zoomAnchor(points, plotX, y);
      zoomAxis(plotX, anchorX, magnification);
      zoomAxis(y, anchorY, magnification);
    }
  }
  const xTicks = axisTicks(plotX, xTickCount);
  const yTicks = axisTicks(y, 5);
  const barX = scaleBand(bars.map(([name]) => name), [left, right]).padding(0.24);
  const makeLine = line<[number, number | null]>()
    .defined(([, value]) => value !== null)
    .x(([x]) => plotX(x))
    .y(([, value]) => y(value ?? 0));

  function inspectPoint(event: PointerEvent<SVGSVGElement>) {
    const position = pointInPlot(event.currentTarget, event);
    let text: string | undefined;
    if (position) {
      const { x, y: cursorY } = position;
      if (data.kind === "bar") {
        const bar = bars.find(([name]) => {
          const start = barX(name) ?? 0;
          return x >= start && x <= start + barX.bandwidth();
        });
        if (bar) text = `${bar[0]} · ${formatValue(bar[1])}`;
      } else {
        let distance = 24 ** 2;
        for (const item of series) {
          for (const [sampleX, sampleY] of item.points) {
            if (sampleY === null) continue;
            const px = plotX(sampleX);
            const py = y(sampleY);
            const nextDistance = (x - px) ** 2 + (cursorY - py) ** 2;
            if (px < left || px > right || py < top || py > bottom || nextDistance >= distance) continue;
            distance = nextDistance;
            text = `${item.label} · (${formatValue(sampleX)}, ${formatValue(sampleY)})`;
          }
        }
      }
    }
    setReadout(text);
  }

  const hasHorizontalZero = y.domain()[0] < 0 && y.domain()[1] > 0;
  const hasVerticalZero = data.kind !== "bar" && plotX.domain()[0] < 0 && plotX.domain()[1] > 0;
  const categoryLabelWidth = barX.step();
  return (
    <figure className="my-4 min-w-0 w-full max-w-2xl overflow-hidden whitespace-normal rounded-2xl border border-border/70 bg-card text-card-foreground">
      <figcaption className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-4 pt-4">
        <div className="min-w-0 flex-[1_1_9rem] space-y-1">
          <div id={`${chartId}-title`} className="break-words text-sm font-semibold"><MathChartLabel label={data.title} /></div>
          <div id={`${chartId}-description`} className="break-words text-xs leading-relaxed text-muted-foreground"><MathChartLabel label={data.description} /></div>
        </div>
        <div role="group" aria-label={t("mathChart.zoom")} className="flex shrink-0 items-center rounded-lg border border-border/70">
          <Button type="button" variant="ghost" size="icon" className="size-9" disabled={zoomStep === 0}
            aria-label={t("mathChart.zoomOut")} title={t("mathChart.zoomOut")} onClick={() => changeZoom(currentZoomStep.current - 1)}>
            <ZoomOut aria-hidden="true" className="size-4" />
          </Button>
          <Button type="button" variant="ghost" size="sm" className="h-9 min-w-12 px-2 text-xs tabular-nums" disabled={zoomStep === 0}
            aria-label={`${zoomPercent} · ${t("mathChart.resetZoom")}`} title={t("mathChart.resetZoom")} onClick={() => changeZoom(0)}>
            {zoomPercent}
          </Button>
          <Button type="button" variant="ghost" size="icon" className="size-9" disabled={zoomStep === maxZoomStep}
            aria-label={t("mathChart.zoomIn")} title={t("mathChart.zoomIn")} onClick={() => changeZoom(currentZoomStep.current + 1)}>
            <ZoomIn aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </figcaption>
      <div ref={container} className="mt-3 overflow-x-auto">
        <svg ref={plot} viewBox={`0 0 ${width} ${chartHeight}`} className="block w-full min-w-[240px] text-muted-foreground"
          role="img" aria-labelledby={`${chartId}-title`} aria-describedby={`${chartId}-description ${chartId}-axes`}
          onPointerMove={inspectPoint} onPointerDown={inspectPoint} onPointerLeave={() => setReadout(undefined)}>
          <desc id={`${chartId}-axes`}>{chartLabelText(data.xLabel)} · {chartLabelText(data.yLabel)}</desc>
          <defs>
            <clipPath id={`${chartId}-plot`}>
              <rect className={data.kind === "bar" ? undefined : "math-chart-reveal"} x={left} y={top} width={right - left} height={bottom - top} />
            </clipPath>
          </defs>
          <g fill="currentColor" fontSize="11" aria-hidden="true">
            {yTicks.map(value => (
              <g key={value} transform={`translate(0 ${y(value)})`}>
                <line x1={left} x2={right} stroke="currentColor" opacity={value === 0 && hasHorizontalZero ? 0.64 : 0.19} />
                <text x={left - 6} textAnchor="end" dominantBaseline="middle">{formatValue(value)}</text>
              </g>
            ))}
            {data.kind === "bar" ? bars.map(([name]) => (
              <MathChartAxisLabel key={name} label={name} x={(barX(name) ?? 0) + (barX.bandwidth() - categoryLabelWidth) / 2}
                y={bottom} width={categoryLabelWidth} />
            )) : xTicks.map(value => (
              <g key={value} transform={`translate(${plotX(value)} 0)`}>
                <line y1={top} y2={bottom} stroke="currentColor" opacity={value === 0 && hasVerticalZero ? 0.64 : 0.19} />
                <text y={bottom + 16} textAnchor="middle">{formatValue(value)}</text>
              </g>
            ))}
            <path d={`M${left},${top}V${bottom}H${right}`} fill="none" stroke="currentColor" opacity="0.55" />
            <MathChartAxisLabel label={data.xLabel} x={left} y={chartHeight - 29} width={right - left} />
            <g transform={`translate(13 ${(top + bottom) / 2}) rotate(-90)`}>
              <MathChartAxisLabel label={data.yLabel} x={(top - bottom) / 2} y={-13} width={bottom - top} />
            </g>
          </g>
          <g clipPath={`url(#${chartId}-plot)`}>
            {data.kind === "bar" && (
              <g className="math-chart-grow" style={{ transformOrigin: `0 ${y(0)}px` }}>
                {bars.map(([name, value]) => (
                  <rect key={name} x={barX(name)} y={Math.min(y(value), y(0))} width={barX.bandwidth()} height={Math.max(1, Math.abs(y(value) - y(0)))} fill={seriesColors[0]}>
                    <title>{chartLabelText(name)} · {formatValue(value)}</title>
                  </rect>
                ))}
              </g>
            )}
            {series.map((item, index) => {
              const color = seriesColors[index];
              const accessibleLabel = chartLabelText(item.label);
              const validPoints = item.points.filter((point): point is [number, number] => point[1] !== null);
              return (
                <g key={index}>
                  {data.kind === "line" && <path d={makeLine(item.points) ?? undefined} fill="none" stroke={color} strokeWidth={2.25} strokeDasharray={seriesDashes[index]} />}
                  {(data.kind === "scatter" || validPoints.length <= 40) && validPoints.map(([x, value], i) => (
                    <circle key={i} cx={plotX(x)} cy={y(value)} r={data.kind === "scatter" ? 3.5 : 2.75} fill={color}>
                      <title>{accessibleLabel} · ({formatValue(x)}, {formatValue(value)})</title>
                    </circle>
                  ))}
                </g>
              );
            })}
          </g>
        </svg>
      </div>
      <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/60 px-4 py-2 text-xs text-muted-foreground">
        {readout ? <span className="break-words"><MathChartLabel label={readout} /></span> : series.map((item, index) => (
          <span key={index} className="inline-flex min-w-0 max-w-full items-center gap-1.5">
            <svg width="16" height="8" className="shrink-0" aria-hidden="true">
              <line x1="0" x2="16" y1="4" y2="4" stroke={seriesColors[index]} strokeWidth="2.25" strokeDasharray={seriesDashes[index]} />
            </svg>
            <span className="min-w-0 break-words"><MathChartLabel label={item.label} /></span>
          </span>
        ))}
      </div>
    </figure>
  );
}
