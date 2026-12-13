import { levelTone } from "../../../alerts/alertLevels";
import { alertTitle } from "../../../alerts/ruleWords";
import type { AlertListItem, ServerEvent, ServerOverview } from "../../../api/types";
import type { TimePick } from "../../../ui/instruments";

/** Something that went wrong at a moment of the Performance chart: an alert that opened, or an event of the server. */
export interface Issue {
  /** When, as an ISO instant: the first of a run of the same event. */
  at: string;
  /** When the run's last one happened; the same as `at` for one alone. */
  until: string;
  /** How many times it happened in the run; 1 for an alert. */
  count: number;
  /** An alert of Veyra's rules, or an event SQL Server reported. */
  kind: "alert" | "event";
  /** What it was, in words: an alert's title, or what an event means as the server words it. */
  label: string;
  /** How bad it was. */
  tone: "bad" | "warn" | "advice";
  /** Where it leads: the alert's page, or the Events area around the moment. */
  href: string;
}

/** One mark of the chart: the issues of one of its steps, counted. */
export interface IssueMark {
  /** The step's start. */
  at: string;
  /** The issue's own words when it is alone, or how many there were. */
  label: string;
  /** How many issues the step holds. */
  count: number;
  /** The worst of its issues, so its dot is red when one of them is critical. */
  tone: Issue["tone"];
}

/** A window's figures, read from the overview's lines. */
export interface WindowFigures {
  /** How many of the chart's steps the window holds. */
  hours: number;
  /** CPU's average and peak share, or null without data. */
  cpu: { average: number; peak: number } | null;
  /** Memory's average share of the machine, or null without data. */
  memory: { average: number; peak: number } | null;
  /** Wait time per second, average and peak, or null without data. */
  waits: { average: number; peak: number } | null;
}

/** Builds the address of an area of the server, over a window of its own when one is given. */
export type WindowLink = (area: string, window?: TimePick) => string;

// How far around an event the Events area opens: the event and what came just before and after it.
const aroundEventMs = 5 * 60_000;

// The same event again within this long belongs to the same run, as a burst of failed logins does.
const runGapMs = 15 * 60_000;

/** The tone of an event of the server. */
const eventTones: Record<ServerEvent["severity"], Issue["tone"]> = {
  warning: "warn",
  caution: "advice",
  ok: "advice",
};

/**
 * The alerts that opened and the events that need something within the range, oldest first, so the chart can show what
 * went wrong at the moment a line rose. The events are read as the Simple Events area reads them: the server leaves
 * out those it rates ok, as its heartbeat and the agent's own logins. The same event again within minutes is one issue
 * that counts them. An alert leads to its own page, an event to the Events area around its run.
 *
 * @param alerts - The server's alerts that opened in the range.
 * @param events - The server's events of the range that need something.
 * @param range - The range the chart shows.
 * @param link - Builds the address of an area over a window.
 * @returns The issues.
 */
export function issuesOf(alerts: AlertListItem[], events: ServerEvent[], range: TimePick, link: WindowLink): Issue[] {
  const from = Date.parse(range.from);
  const to = Date.parse(range.to);
  const within = (at: string) => Date.parse(at) >= from && Date.parse(at) < to;

  const fromAlerts = alerts
    .filter((one) => within(one.openedAt))
    .map<Issue>((one) => ({
      at: one.openedAt,
      until: one.openedAt,
      count: 1,
      kind: "alert",
      label: alertTitle(one.rule, one.block, one.value, false),
      tone: levelTone(one.severity),
      href: `/alerts/${encodeURIComponent(one.id)}`,
    }));
  const runs: { first: ServerEvent; last: ServerEvent; count: number }[] = [];
  const open = new Map<string, { first: ServerEvent; last: ServerEvent; count: number }>();

  for (const one of [...events]
    .filter((event) => within(event.at))
    .sort((x, y) => Date.parse(x.at) - Date.parse(y.at))) {
    const key = `${one.name}|${one.words}`;
    const run = open.get(key);

    if (run && Date.parse(one.at) - Date.parse(run.last.at) <= runGapMs) {
      run.last = one;
      run.count++;
    } else {
      const started = { first: one, last: one, count: 1 };
      runs.push(started);
      open.set(key, started);
    }
  }

  const fromEvents = runs.map<Issue>((run) => ({
    at: run.first.at,
    until: run.last.at,
    count: run.count,
    kind: "event",
    label: (run.first.words || run.first.name).replace(/\.$/, ""),
    tone: eventTones[run.first.severity],
    href: link("events", {
      from: new Date(Date.parse(run.first.at) - aroundEventMs).toISOString(),
      to: new Date(Date.parse(run.last.at) + aroundEventMs).toISOString(),
    }),
  }));

  return [...fromAlerts, ...fromEvents].sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
}

/**
 * The marks of the chart: one per step that holds issues, so a busy hour is one mark that says how many rather than a
 * pile of labels over each other.
 *
 * @param issues - The issues, oldest first.
 * @param starts - The chart's steps' starts.
 * @param bucketSeconds - How long a step is.
 * @returns The marks, oldest first.
 */
export function issueMarks(issues: Issue[], starts: string[], bucketSeconds: number): IssueMark[] {
  const marks = new Map<string, Issue[]>();

  for (const issue of issues) {
    const at = Date.parse(issue.at);
    const start = starts.findLast((one) => Date.parse(one) <= at && at < Date.parse(one) + bucketSeconds * 1000);

    if (start) {
      marks.set(start, [...(marks.get(start) ?? []), issue]);
    }
  }

  return [...marks].map(([at, some]) => ({
    at,
    label: some.length === 1 ? labelOf(some[0] as Issue) : `${some.length} issues`,
    count: some.length,
    tone: some.some((one) => one.tone === "bad") ? "bad" : some.some((one) => one.tone === "warn") ? "warn" : "advice",
  }));
}

/**
 * CPU, memory, and waits over a window picked on the chart, from the lines the overview already holds.
 *
 * @param overview - The overview read.
 * @param window - The window.
 * @returns The figures.
 */
export function windowFigures(overview: ServerOverview, window: TimePick): WindowFigures {
  const from = Date.parse(window.from);
  const to = Date.parse(window.to);
  const { starts, bucketSeconds } = overview.performance;
  const inside = starts.flatMap((start, index) =>
    Date.parse(start) < to && Date.parse(start) + bucketSeconds * 1000 > from ? [index] : [],
  );
  const figure = (line: (number | null)[]) => {
    const values = inside.map((index) => line[index]).filter((value): value is number => typeof value === "number");

    return values.length === 0
      ? null
      : { average: values.reduce((sum, value) => sum + value, 0) / values.length, peak: Math.max(...values) };
  };

  return {
    hours: inside.length,
    cpu: figure(overview.performance.cpu),
    memory: figure(overview.performance.sqlMemoryRatio),
    waits: figure(overview.performance.waitMsPerSecond),
  };
}

/**
 * An issue in words with how many times it happened, as `9 × A login or permission check failed (error 18456)`.
 *
 * @param issue - The issue.
 * @returns The words.
 */
export function labelOf(issue: Issue): string {
  return issue.count > 1 ? `${issue.count} × ${issue.label}` : issue.label;
}
