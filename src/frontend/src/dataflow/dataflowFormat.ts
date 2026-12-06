import type { FlowSignal, FlowState, SenderKind } from "../api/types";

/** Drops a trailing ".0" from a fixed-point number. */
function trim(text: string): string {
  return text.replace(/\.0+$/, "");
}

/**
 * A rate of records per second for a figure, to three significant digits from a thousand up, as the approved mockup
 * reads it.
 *
 * @param perSecond - The rate.
 * @returns Such as `4.70k`, `12.4k`, `850`, `0.4`, or `1.20M`.
 */
export function recordRate(perSecond: number): string {
  if (perSecond >= 1_000_000) {
    return `${(perSecond / 1_000_000).toFixed(2)}M`;
  }

  if (perSecond >= 100_000) {
    return `${Math.round(perSecond / 1000)}k`;
  }

  if (perSecond >= 10_000) {
    return `${(perSecond / 1000).toFixed(1)}k`;
  }

  if (perSecond >= 1000) {
    return `${(perSecond / 1000).toFixed(2)}k`;
  }

  return perSecond >= 10 || Number.isInteger(perSecond) ? String(Math.round(perSecond)) : trim(perSecond.toFixed(1));
}

/**
 * A count of records waiting in a queue or held by it, short.
 *
 * @param count - The count.
 * @returns Such as `11.5k`, `50k`, `4k`, `1.2M`, or `850`.
 */
export function shortRecords(count: number): string {
  if (count >= 1_000_000) {
    return `${trim((count / 1_000_000).toFixed(1))}M`;
  }

  if (count >= 1000) {
    return `${trim((count / 1000).toFixed(1))}k`;
  }

  return String(Math.round(count));
}

/**
 * The size of a store, in powers of 1024 like the storage budget, with one decimal below 100 so stores of similar
 * size read apart.
 *
 * @param bytes - The size, or null when unknown.
 * @returns Such as `41.2 GB`, `22.0 GB`, `312 MB`, or `—`.
 */
export function storeSize(bytes: number | null): string {
  if (bytes === null) {
    return "—";
  }

  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;

  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }

  return `${unit > 0 && value < 100 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/**
 * How full a queue is, as a whole percentage.
 *
 * @param ratio - From 0 to 1.
 * @returns Such as `23%`; above 0 but below 1 % reads `<1%`, so a queue with records never reads empty.
 */
export function fullShare(ratio: number): string {
  if (ratio > 0 && ratio < 0.005) {
    return "<1%";
  }

  return `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%`;
}

/**
 * The time from received to searchable, split into its figure and unit.
 *
 * @param seconds - The lag, or null without writes.
 * @returns Such as `{ value: "0.4", unit: "s" }`, `{ value: "2.5", unit: "min" }`, or a dash.
 */
export function lagParts(seconds: number | null): { value: string; unit: string } {
  if (seconds === null) {
    return { value: "—", unit: "" };
  }

  if (seconds < 10) {
    return { value: seconds.toFixed(1), unit: "s" };
  }

  if (seconds < 60) {
    return { value: String(Math.round(seconds)), unit: "s" };
  }

  return { value: trim((seconds / 60).toFixed(1)), unit: "min" };
}

/**
 * How the lag reads: fine under 5 seconds, worth a look under 30, bad from 30.
 *
 * @param seconds - The lag, or null.
 * @returns The state; unknown without writes.
 */
export function lagState(seconds: number | null): FlowState {
  if (seconds === null) {
    return "unknown";
  }

  if (seconds < 5) {
    return "ok";
  }

  return seconds < 30 ? "caution" : "warning";
}

/**
 * What a signal's records are called, as a lost figure counts them.
 *
 * @param signal - The signal, or null when none is named.
 * @param count - How many, for the singular.
 * @returns `spans`, `points`, `records`, or their singulars.
 */
export function recordNoun(signal: FlowSignal | null, count: number): string {
  const one = count === 1;

  switch (signal) {
    case "traces":
      return one ? "span" : "spans";
    case "metrics":
      return one ? "point" : "points";
    default:
      return one ? "record" : "records";
  }
}

/**
 * What one sender of a kind is: the services an SDK runs in, the hosts a Collector runs on, the agents, or the apps.
 *
 * @param kind - The kind.
 * @param count - How many, for the singular.
 * @returns Such as `6 services`, `1 host`, or `2 agents`.
 */
export function senderCount(kind: SenderKind, count: number): string {
  const nouns: Record<SenderKind, [string, string]> = {
    sdk: ["service", "services"],
    collector: ["host", "hosts"],
    agent: ["agent", "agents"],
    browser: ["app", "apps"],
  };

  return `${count} ${nouns[kind][count === 1 ? 0 : 1]}`;
}

/**
 * How long ago a run finished, counted from the answer's own time so a slow clock in the browser does not skew it.
 *
 * @param instant - When it finished.
 * @param at - When the answer was made.
 * @returns Such as `4 s ago`, `12 min ago`, `2 h ago`, or `3 d ago`.
 */
export function agoWords(instant: string, at: string): string {
  const seconds = Math.max(0, Math.round((new Date(at).getTime() - new Date(instant).getTime()) / 1000));

  if (seconds < 60) {
    return `${seconds} s ago`;
  }

  if (seconds < 3600) {
    return `${Math.round(seconds / 60)} min ago`;
  }

  if (seconds < 86_400) {
    return `${Math.round(seconds / 3600)} h ago`;
  }

  return `${Math.round(seconds / 86_400)} d ago`;
}

/**
 * The width of a flow line: from 1.5 px for a trickle to 5 px for the busiest flow, on a square-root scale so small
 * flows still show.
 *
 * @param perSecond - The flow's rate.
 * @param busiest - The busiest flow on the screen.
 * @returns The width in pixels; 1 for a flow that stopped.
 */
export function flowWidth(perSecond: number, busiest: number): number {
  if (perSecond <= 0 || busiest <= 0) {
    return 1;
  }

  return Math.round((1.5 + 3.5 * Math.sqrt(Math.min(1, perSecond / busiest))) * 10) / 10;
}

/**
 * How long a dash of light takes to move one step along a moving flow line, in seconds: the busier the line against the
 * busiest one, the faster, from 1.5 s for a trickle to 0.5 s for the busiest, on the same square-root scale as its
 * width.
 *
 * @param perSecond - Records per second along the line.
 * @param busiest - The busiest flow on the screen.
 * @returns The seconds one dash takes to move into the next one's place.
 */
export function moveSeconds(perSecond: number, busiest: number): number {
  const share = busiest > 0 ? Math.sqrt(Math.min(1, Math.max(0, perSecond) / busiest)) : 0;

  return Math.round((1.5 - share) * 10) / 10;
}

/** The screen behind each piece of Veyra's own work, by its ID. */
const workScreens: Record<string, string> = {
  "alert-evaluation": "/alerts",
  "notification-delivery": "/notifications",
  "storage-maintenance": "/settings?section=Data",
  "issue-tracking": "/issues",
  digest: "/settings?section=Email",
  "agent-probes": "/settings?section=Agents",
  "access-cleanup": "/users",
  "settings-refresh": "/settings",
};

/**
 * The screen that shows what a piece of Veyra's own work looks after.
 *
 * @param id - The work's ID.
 * @returns The path, or null for work this app does not know.
 */
export function workHref(id: string): string | null {
  return workScreens[id] ?? null;
}

/**
 * The state words a screen reader hears for a dot.
 *
 * @param state - The state.
 * @returns Such as `ok` or `needs a look`.
 */
export function stateWords(state: FlowState): string {
  switch (state) {
    case "warning":
      return "warning";
    case "caution":
      return "needs a look";
    case "ok":
      return "ok";
    default:
      return "not seen yet";
  }
}
