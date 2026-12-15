import { Link, useSearchParams } from "react-router";

import { withWindow } from "../../../alerts/alertLeads";
import type { ServerOverview } from "../../../api/types";
import { formatBytes } from "../../../home/homeFormat";
import { liveAtHref, waitsHref } from "../../../metrics/database/leads";
import type { ServerIssues } from "../../../metrics/database/useServerIssues";
import { HelpTip } from "../../../ui/HelpTip";
import { PickChip, TimeChart, timePick, usePick, type TimePick, type TimeSeries } from "../../../ui/instruments";
import { clockOf, momentOf } from "../../../ui/instruments/format";
import { issueMarks, issuesOf, labelOf, windowFigures, type Issue } from "./performanceWindow";
import { CardTitle, seriesOver } from "./sqlParts";

/** Builds the address of one of the server's areas, keeping the range. */
type AreaLink = (area: string, extra?: { query?: Record<string, string>; hash?: string }) => string;

/** Props for {@link PerformanceCard}. */
export interface PerformanceCardProps {
  /** The overview read. */
  overview: ServerOverview;
  /** SQL Server's memory as a share of the machine's, or null when either is unknown. */
  memoryShare: number | null;
  /** The server's alerts and events of the range, or null while they are read. */
  issues: ServerIssues | null;
  /** The engine. */
  engine: string;
  /** The server. */
  server: string;
  /** Builds the address of one of the server's areas, keeping the range. */
  area: AreaLink;
}

/** The address key of the window picked on the chart (ADR 0058). */
const pickKey = "when";

/** The address key of the window the chart is zoomed into (VEY-236), so Back undoes a zoom. */
const zoomKey = "zoom";

/** A drag across at least this many steps zooms into it as well as picking it; a click on one hour only picks it. */
const zoomSteps = 3;

/** A share in percent. */
const percent = (value: number) => `${Math.round(value * 100)}%`;

/** Wait time per second in words. */
const perSecond = (value: number) => `${Math.round(value)} ms/s`;

/**
 * The Performance card of a SQL Server's overview (VEY-232): CPU, memory, and waits in short, then in one chart over
 * the range with the alerts and events of the range marked where they happened. A click on an hour, or a drag across
 * the chart, picks a window, kept in the address; the panel under the chart then says how the window went, lists what
 * went wrong in it, and opens the sessions, statements, waits, blocking, and events of exactly that window.
 *
 * @param props - The overview, the memory share, the issues, and how to reach the areas.
 * @returns The card.
 */
export function PerformanceCard({ overview, memoryShare, issues, engine, server, area }: PerformanceCardProps) {
  const [params] = useSearchParams();
  const range = { from: overview.from, to: overview.to };
  const { pick, setPick, clear, asRange } = usePick(timePick, pickKey, { within: range });
  const zoom = usePick(timePick, zoomKey, { within: range });
  const { starts, bucketSeconds } = overview.performance;
  const over = { from: overview.from, to: overview.to, starts };
  const windowOf = (name: string, window?: TimePick) => (window ? withWindow(area(name), window) : area(name));
  const found = issues ? issuesOf(issues.alerts, issues.events, range, windowOf) : [];
  const marks = issueMarks(found, starts, bucketSeconds);
  // What the hint counts is what the chart marks: an issue before the first step has no mark.
  const marked = marks.reduce((sum, mark) => sum + mark.count, 0);
  const rangeMs = Date.parse(range.to) - Date.parse(range.from);
  // The chart draws only what lies in the zoom; its figures and the panel below keep the whole range.
  const inZoom = (at: string) => !zoom.pick || inside(at, zoom.pick);
  const zoomed = (one: TimeSeries): TimeSeries => ({ ...one, points: one.points.filter((point) => inZoom(point.at)) });
  const zoomTo = (window: TimePick) => {
    const from = Math.max(Date.parse(range.from), Date.parse(window.from));
    const to = Math.min(Date.parse(range.to), Date.parse(window.to));

    // Out to the whole range takes the zoom out; in past a few hours stays where it is.
    if (to - from >= rangeMs) {
      zoom.clear();
    } else if (to - from >= bucketSeconds * 1000 * zoomSteps) {
      zoom.setPick({ from: new Date(from).toISOString(), to: new Date(to).toISOString() });
    }
  };
  const picked = (window: TimePick) => {
    setPick(window);

    if (Date.parse(window.to) - Date.parse(window.from) >= bucketSeconds * 1000 * zoomSteps) {
      zoomTo(window);
    }
  };
  const stepOf = (at: string): TimePick => ({
    from: at,
    to: new Date(Date.parse(at) + bucketSeconds * 1000).toISOString(),
  });

  return (
    <section
      data-panel
      className="cn-card sq-performance"
      aria-labelledby="sq-performance"
      data-assistant-part="performance"
    >
      <header>
        <CardTitle id="sq-performance" icon="activity" title="Performance" subtitle="CPU, memory & waits" />
        <HelpTip label="Instance performance">
          SQL Server&apos;s share of the CPU and of the machine&apos;s memory over the range, and the time sessions
          spent waiting each second, idle waits left out, on their own scale at the right. The line on top sums them up;
          each opens its area. The dots above the chart are the alerts and server events of each hour: bigger for more,
          red when one is critical. Click an hour to pick it, or drag across the chart to zoom into a window and pick
          it: the panel below says how it went, what went wrong in it, and opens its sessions, statements, waits,
          blocking, and events. + and − or Ctrl with the wheel zoom too; the chip above the chart takes the zoom out. A
          gap means no data came.
        </HelpTip>
      </header>
      <PerformanceShort overview={overview} memoryShare={memoryShare} area={area} />
      <div className="sq-chart">
        {zoom.pick && (
          <PickChip
            label={`Zoomed: ${momentOf(zoom.pick.from, range.from, range.to)} – ${clockOf(zoom.pick.to)}`}
            onClear={zoom.clear}
            onUseAsRange={zoom.asRange}
          />
        )}
        <TimeChart
          title="CPU, memory, and waits"
          marksPanel={overview.performance.waitMsPerSecond.every((value) => value === null)}
          format={percent}
          height={200}
          tallest={360}
          series={[
            seriesOver("CPU (instance)", "var(--accent)", overview.performance.cpu, over, true),
            seriesOver("Memory (SQL)", "var(--info-fg)", overview.performance.sqlMemoryRatio, over, true),
            {
              ...seriesOver("Waits", "var(--metric-violet)", overview.performance.waitMsPerSecond, over),
              right: { format: perSecond },
            },
          ].map(zoomed)}
          events={marks
            .filter((mark) => inZoom(mark.at))
            .map((mark) => ({
              at: mark.at,
              count: mark.count,
              tone: mark.tone,
              label: mark.label,
              lead: { onOpen: () => setPick(stepOf(mark.at)), says: "Click to see what went wrong then" },
            }))}
          pick={pick}
          onPick={picked}
          onZoom={zoomTo}
          moment={(moment) => ({
            onOpen: () => setPick({ from: moment.at, to: moment.until }),
            says: "Click to see what happened in this hour",
          })}
        />
      </div>
      {pick ? (
        <WindowPanel
          overview={overview}
          window={pick}
          issues={issues === null ? null : found.filter((one) => inside(one.at, pick))}
          open={{
            sessions: liveAtHref(engine, server, pick.from, params),
            statements: windowOf("queries", pick),
            waits: waitsHref(engine, server, params, {
              ...pick,
              types: overview.waits.types.map((one) => one.type),
            }),
            blocking: windowOf("blocking", pick),
            events: windowOf("events", pick),
          }}
          onClear={clear}
          onUseAsRange={asRange}
        />
      ) : (
        <p className="sq-window-hint">
          Click an hour to see what happened then, or drag across the chart to zoom in
          {marked > 0 ? ` · ${marked} ${marked === 1 ? "issue" : "issues"} marked in this range` : ""}
        </p>
      )}
    </section>
  );
}

/** Whether a moment falls within a window. */
function inside(at: string, window: TimePick): boolean {
  return Date.parse(at) >= Date.parse(window.from) && Date.parse(at) < Date.parse(window.to);
}

/** Props for {@link WindowPanel}. */
interface WindowPanelProps {
  /** The overview read. */
  overview: ServerOverview;
  /** The window picked. */
  window: TimePick;
  /** What went wrong in it, or null while it is read. */
  issues: Issue[] | null;
  /** Where each area of the window is. */
  open: { sessions: string; statements: string; waits: string; blocking: string; events: string };
  /** Takes the pick out. */
  onClear: () => void;
  /** Makes the window the page's range. */
  onUseAsRange: () => void;
}

/**
 * How a picked window went: CPU, memory, and waits in it, what went wrong in it, and the ways into it.
 *
 * @param props - The window, its issues, and where its areas are.
 * @returns The panel.
 */
function WindowPanel({ overview, window, issues, open, onClear, onUseAsRange }: WindowPanelProps) {
  const figures = windowFigures(overview, window);
  const words = `${momentOf(window.from, overview.from, overview.to)}–${clockOf(window.to)}`;

  return (
    <div className="sq-window" role="region" aria-label="The window picked">
      <div className="sq-window-head">
        <PickChip label={words} onClear={onClear} onUseAsRange={onUseAsRange} />
        <dl className="sq-window-figures">
          <div>
            <dt>CPU</dt>
            <dd>{figures.cpu ? `${percent(figures.cpu.average)} · peak ${percent(figures.cpu.peak)}` : "no data"}</dd>
          </div>
          <div>
            <dt>Memory</dt>
            <dd>{figures.memory ? percent(figures.memory.average) : "no data"}</dd>
          </div>
          <div>
            <dt>Waits</dt>
            <dd>
              {figures.waits
                ? `${perSecond(figures.waits.average)} · peak ${perSecond(figures.waits.peak)}`
                : "no data"}
            </dd>
          </div>
        </dl>
      </div>
      <div className="sq-window-body">
        <div>
          <h3>What went wrong</h3>
          {issues === null ? (
            <p className="cn-meta">Reading the alerts and events…</p>
          ) : issues.length === 0 ? (
            <p className="cn-meta">No alerts opened and the server reported nothing that needs you in this window.</p>
          ) : (
            <ul className="sq-window-issues">
              {issues.map((issue, index) => (
                <li key={`${issue.at}-${index}`}>
                  <Link to={issue.href} className={`sq-issue ${issue.tone}`}>
                    <time dateTime={issue.at}>
                      {issue.until === issue.at || clockOf(issue.until) === clockOf(issue.at)
                        ? clockOf(issue.at)
                        : `${clockOf(issue.at)}–${clockOf(issue.until)}`}
                    </time>
                    <span title={issue.label}>{labelOf(issue)}</span>
                    <small>{issue.kind === "alert" ? "Alert" : "Event"}</small>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <nav aria-label="Open the window">
          <h3>Look into it</h3>
          <ul className="sq-window-open">
            <li>
              <Link to={open.sessions}>Sessions at {clockOf(window.from)}</Link>
            </li>
            <li>
              <Link to={open.statements}>Statements</Link>
            </li>
            <li>
              <Link to={open.waits}>Waits</Link>
            </li>
            <li>
              <Link to={open.blocking}>Blocking</Link>
            </li>
            <li>
              <Link to={open.events}>Events</Link>
            </li>
          </ul>
        </nav>
      </div>
    </div>
  );
}

/** Props for {@link PerformanceShort}. */
interface PerformanceShortProps {
  /** The overview read. */
  overview: ServerOverview;
  /** SQL Server's memory as a share of the machine's, or null when either is unknown. */
  memoryShare: number | null;
  /** Builds the address of one of the server's areas. */
  area: AreaLink;
}

/**
 * Performance in one line of words over the chart: CPU's average and peak over the range, the memory SQL Server holds
 * and its share of the machine, and the wait time per second with the wait type most of it went to. Each opens the
 * area that explains it: statements for CPU, the server for memory, Waits for waits.
 *
 * @param props - The overview, the memory share, and the area links.
 * @returns The list.
 */
function PerformanceShort({ overview, memoryShare, area }: PerformanceShortProps) {
  const cpu = present(overview.performance.cpu);
  const waits = present(overview.performance.waitMsPerSecond);
  const top = overview.waits.types.find((one) => one.type !== "Other");
  const memory = overview.figures.sqlMemory.value;
  const machine = overview.machine.memoryBytes;

  return (
    // Three more figures in words, so Advanced only (VEY-242): Simple keeps its four figures and the chart.
    <ul className="sq-short advanced-only" aria-label="Performance in short">
      <li>
        <Link to={area("queries")}>
          <small>CPU</small>
          <span>
            {cpu.length === 0 ? "no data" : `average ${percent(mean(cpu))} · peak ${percent(Math.max(...cpu))}`}
          </span>
        </Link>
      </li>
      <li>
        <Link to={area("server")}>
          <small>Memory</small>
          <span>
            {memory === null
              ? "no data"
              : memoryShare === null || !machine
                ? formatBytes(memory)
                : `${formatBytes(memory)} · ${percent(memoryShare)} of ${formatBytes(machine)}`}
          </span>
        </Link>
      </li>
      <li>
        <Link to={area("waits")}>
          <small>Waits</small>
          <span>
            {waits.length === 0 ? "no data" : `${perSecond(mean(waits))}${top ? ` · mostly ${top.type}` : ""}`}
          </span>
        </Link>
      </li>
    </ul>
  );
}

/** The values of a line that are there. */
function present(values: (number | null)[]): number[] {
  return values.filter((value): value is number => value !== null);
}

/** The average of values that are there. */
function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
