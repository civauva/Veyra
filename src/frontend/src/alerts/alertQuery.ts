import type { AlertQuery, AlertRule, AlertSeverity, AlertSummary } from "../api/types";
import { formatDuration } from "./alertFormat";
import { alertLevels } from "./alertLevels";
import { ruleOrder } from "./ruleWords";

/*
 * The Alerts list's filters, kept in the address, and its words, shared by every look's Alerts screen (ADR 0021).
 */

/** The periods the screen offers, in days; resolved alerts are kept 90 days by default. */
export const periods = [30, 90] as const;

/** The longest period the alert history answers, in days: resolved alerts are kept 90 days by default. */
const longestDays = 90;

/** How far now may run past a window's start and still count as the same whole days. */
const slackMilliseconds = 5 * 60_000;

/**
 * The days a time window covers, for a look whose top bar chooses the range (ADR 0022): whole days counted back from
 * now to the window's start, at least one and at most the history kept, as the alerts are read by days.
 *
 * @param window - The window, as ISO instants.
 * @param now - The moment counted from; now by default.
 * @returns The days, from 1 to 90.
 */
export function daysOfWindow(window: { from: string; to: string }, now = Date.now()): number {
  // The window is worked out a moment before now is read; a few minutes of slack keep 7 days from reading as 8.
  const days = Math.ceil((now - Date.parse(window.from) - slackMilliseconds) / 86_400_000);

  return Number.isFinite(days) ? Math.min(longestDays, Math.max(1, days)) : 30;
}

/** The sentence under the title. */
export function summarySentence(summary: AlertSummary, days: number): string {
  const open =
    summary.open === 0
      ? "No alert is open."
      : summary.open === 1
        ? "One alert is open."
        : `${summary.open} alerts are open.`;
  const last = days === 1 ? "the last day" : `the last ${days} days`;
  const period =
    summary.total === 0
      ? ` No alerts in ${last}.`
      : ` ${summary.total} ${summary.total === 1 ? "alert" : "alerts"} in ${last}` +
        (summary.medianSeconds === null
          ? "."
          : `; the median cleared in ${formatDuration(summary.medianSeconds * 1000)}.`);

  return open + period;
}

/** How many alerts a state filter holds over the period. */
export function stateCount(summary: AlertSummary, state: AlertQuery["state"]): number {
  return state === "open" ? summary.open : state === "resolved" ? summary.resolved : summary.total;
}

/** The filters from the address; anything unknown falls back to the default. */
export function readQuery(params: URLSearchParams): Omit<AlertQuery, "environment"> {
  const days = Number(params.get("days"));
  const state = params.get("state");

  return {
    days: periods.includes(days as (typeof periods)[number]) ? days : 30,
    state: state === "open" || state === "resolved" ? state : "all",
    rules: params
      .getAll("rule")
      .filter((rule): rule is AlertRule => (ruleOrder as string[]).includes(rule) || /^log:[0-9a-f-]{36}$/.test(rule)),
    text: params.get("q") ?? "",
    ...severityOf(params.get("severity")),
    ...dayOf(params.get("day")),
  };
}

/** A picked level from the address, kept only when it is one of the three (ADR 0061). */
function severityOf(value: string | null): { severity?: AlertSeverity } {
  const level = alertLevels.find((one) => one === value);

  return level ? { severity: level } : {};
}

/** A picked day from the address, kept only when it is a calendar day. */
function dayOf(value: string | null): { day?: string } {
  if (value === null || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return {};
  }

  // A day such as 2026-13-40 matches the pattern but is not on the calendar.
  const date = new Date(`${value}T00:00:00Z`);

  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? { day: value } : {};
}

/**
 * A picked day in words, for its chip: the day, and how many alerts opened on it when that is known. The count is of
 * every alert that opened that day, as its cell or bar counts them; the list below may be narrowed further, so the
 * words say what was counted rather than how many rows follow.
 *
 * @param day - The calendar day, as `2026-11-10`.
 * @param count - How many alerts opened on it, or null when not known.
 * @returns For example `Tue, Nov 10 · 3 opened that day`.
 */
export function dayWords(day: string, count: number | null): string {
  // A calendar day of the person's zone, read as UTC only to take its parts apart.
  const words = new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

  return count === null ? words : `${words} · ${count} opened that day`;
}

/** The filters as address parameters, leaving out the defaults. */
export function writeQuery(query: Omit<AlertQuery, "environment">): URLSearchParams {
  const params = new URLSearchParams();

  if (query.days !== 30) {
    params.set("days", String(query.days));
  }

  if (query.state !== "all") {
    params.set("state", query.state);
  }

  for (const rule of query.rules) {
    params.append("rule", rule);
  }

  if (query.text) {
    params.set("q", query.text);
  }

  if (query.severity) {
    params.set("severity", query.severity);
  }

  if (query.day) {
    params.set("day", query.day);
  }

  return params;
}
