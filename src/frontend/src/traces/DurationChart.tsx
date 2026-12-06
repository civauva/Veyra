import type { TraceDurationPoint } from "../api/types";
import { DotChart, type BandPick, type Dot } from "../ui/instruments";
import { formatDuration } from "./traceMath";

/** Props for {@link DurationChart}. */
interface DurationChartProps {
  /** The traces to draw: every failed and slow one, and a sample of the rest. */
  points: TraceDurationPoint[];
  /** The 95th percentile, drawn as a line; traces above it are slow. Null when there are no traces. */
  p95Ms: number | null;
  /** How many traces were read, which the points sample. */
  read: number;
  /** How many traces read failed, counted on the server (VEY-68). */
  failed: number;
  /** How many traces read were slow and did not fail, counted on the server (VEY-68). */
  slow: number;
  /** The start of the window on the time axis. */
  from: Date;
  /** The end of the window. */
  to: Date;
  /** The box picked earlier, drawn on the chart; null when none is. */
  picked: BandPick | null;
  /** Called with the box the person dragged: a pick, which narrows the list below and never the range (ADR 0058). */
  onPick: (box: BandPick) => void;
  /** The address of a trace's page, with the time range kept, so each dot is a link to it (ADR 0058). */
  href: (point: TraceDurationPoint) => string;
}

/**
 * Every trace of the window as a dot on the shared dot chart (ADR 0058): when it started and, on a logarithmic scale,
 * how long it took. Failed traces are red and slow ones amber, so an incident shows as a band of colour. A dot is a
 * link to its trace; dragging a box picks traces by time and duration. The filter panel offers the same choices by keyboard.
 */
export function DurationChart({
  points,
  p95Ms,
  read,
  failed,
  slow,
  from,
  to,
  picked,
  onPick,
  href,
}: DurationChartProps) {
  const byId = new Map(points.map((point) => [point.traceId, point]));
  const dots: Dot[] = points.map((point) => ({
    id: point.traceId,
    at: point.start,
    value: point.durationMs,
    tone: toneOf(point, p95Ms),
  }));

  return (
    <div className="duration-chart">
      <DotChart
        title="Trace durations"
        summary={`Duration of ${read} traces: ${failed} failed, ${slow} slower than the 95th percentile${
          p95Ms === null ? "" : ` of ${formatDuration(p95Ms)}`
        }.`}
        dots={dots}
        from={from.toISOString()}
        to={to.toISOString()}
        format={formatDuration}
        line={p95Ms === null ? null : { value: p95Ms, label: "p95" }}
        dot={(one) => {
          const point = byId.get(one.id);

          return point ? { href: href(point), says: "Click to open the trace" } : null;
        }}
        pick={picked}
        onPick={onPick}
      />
    </div>
  );
}

/** How a trace went: failed, slower than the 95th percentile, or ok. */
function toneOf(point: TraceDurationPoint, p95Ms: number | null): Dot["tone"] {
  if (point.failed) {
    return "failed";
  }

  return p95Ms !== null && point.durationMs >= p95Ms ? "slow" : "ok";
}
