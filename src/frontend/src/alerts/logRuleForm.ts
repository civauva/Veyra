import type { LogRule, LogRuleComparison, LogRuleInput, LogRuleSeverity, LogWindows } from "../api/types";
import { formatClock } from "../logs/format";

/*
 * The form of a rule on a log query (ADR 0060 section 5) as the editor holds it, and the words of its preview. Kept
 * apart from the screen so the rules of the form are tested without drawing it.
 */

/** The windows the editor offers, in minutes; the server takes any from 1 to 60. */
export const windowChoices = [1, 2, 5, 10, 15, 30, 60] as const;

/** A rule as the editor holds it: what the person typed, before the server checks it. */
export interface LogRuleForm {
  /** Its name. */
  name: string;
  /** The log query whose lines count. */
  query: string;
  /** The only environment whose lines count; empty for every one. */
  environment: string;
  /** What its alert is on. */
  subjectKind: "service" | "host";
  /** The service's or host's name. */
  subjectName: string;
  /** How far back it counts, in minutes. */
  windowMinutes: number;
  /** Whether more or fewer lines alert. */
  comparison: LogRuleComparison;
  /** The count, as typed. */
  threshold: string;
  /** Its level. */
  severity: LogRuleSeverity;
  /** What its alert means. */
  meaning: string;
  /** How to fix what it found. */
  fix: string;
  /** Whether it is checked. */
  enabled: boolean;
  /** The channels it sends to; empty for every channel that wants its level. */
  channels: string[];
}

/**
 * The form to start from: a saved rule as it is, or a new one from what the address gives, as when Explore's "Alert
 * on this query" opens it with its query, environment, and the service the query names.
 *
 * @param rule - The rule to change, or null for a new one.
 * @param params - The address's parameters: `q`, `environment`, `kind`, and `name`.
 * @returns The form.
 */
export function formOf(rule: LogRule | null, params: URLSearchParams): LogRuleForm {
  if (rule) {
    return {
      name: rule.name,
      query: rule.query,
      environment: rule.environment ?? "",
      subjectKind: rule.subjectKind,
      subjectName: rule.subjectName,
      windowMinutes: rule.windowMinutes,
      comparison: rule.comparison,
      threshold: String(rule.threshold),
      severity: rule.severity,
      meaning: rule.meaning,
      fix: rule.fix,
      enabled: rule.enabled,
      channels: rule.channels,
    };
  }

  const query = params.get("q") ?? "";
  const named = serviceOf(query);

  return {
    name: "",
    query,
    environment: params.get("environment") ?? "",
    subjectKind: params.get("kind") === "host" ? "host" : "service",
    subjectName: params.get("name") ?? named ?? "",
    windowMinutes: 5,
    comparison: "above",
    threshold: "5",
    severity: "warning",
    meaning: "",
    fix: "",
    enabled: true,
    channels: [],
  };
}

/**
 * The one service a query names, so a rule made from it is on that service at once.
 *
 * @param query - The query.
 * @returns The service of its only `service:` term, or null when it names none or several.
 */
export function serviceOf(query: string): string | null {
  const names = [...query.matchAll(/(?:^|[\s(])service:(?:"((?:[^"\\]|\\.)*)"|([^\s()"]+))/g)].map(
    (match) => match[1]?.replace(/\\(.)/g, "$1") ?? match[2] ?? "",
  );
  const distinct = [...new Set(names.filter((name) => name !== "" && !name.includes("*")))];

  return distinct.length === 1 ? (distinct[0] ?? null) : null;
}

/**
 * The rule as the API takes it.
 *
 * @param form - The form.
 * @returns The input; the server checks every field.
 */
export function inputOf(form: LogRuleForm): LogRuleInput {
  return {
    name: form.name.trim(),
    query: form.query.trim(),
    environment: form.environment.trim() || null,
    subjectKind: form.subjectKind,
    subjectName: form.subjectName.trim(),
    windowMinutes: form.windowMinutes,
    comparison: form.comparison,
    threshold: thresholdOf(form),
    severity: form.severity,
    meaning: form.meaning.trim(),
    fix: form.fix.trim(),
    enabled: form.enabled,
    channels: form.channels,
  };
}

/**
 * The count as a number, or NaN when what was typed is not a whole number.
 *
 * @param form - The form.
 * @returns The count.
 */
export function thresholdOf(form: Pick<LogRuleForm, "threshold">): number {
  return /^\s*\d+\s*$/.test(form.threshold) ? Number(form.threshold) : Number.NaN;
}

/** A run of windows in a row that passed the count: one time the rule would have alerted. */
export interface Firing {
  /** The start of its first window. */
  from: string;
  /** The end of its last window. */
  to: string;
}

/**
 * The times a rule would have alerted in its preview: each run of passing windows once.
 *
 * @param preview - The preview.
 * @returns The runs, oldest first.
 */
export function firingsOf(preview: LogWindows): Firing[] {
  const step = preview.windowSeconds * 1000;
  const runs: Firing[] = [];
  let open: Firing | null = null;

  for (const window of preview.windows) {
    const end = new Date(Date.parse(window.start) + step).toISOString();

    if (window.passes) {
      open = open ? { from: open.from, to: end } : { from: window.start, to: end };
    } else if (open) {
      runs.push(open);
      open = null;
    }
  }

  return open ? [...runs, open] : runs;
}

/**
 * The preview in one sentence, as the mockup words it.
 *
 * @param preview - The preview.
 * @returns For example `It would have fired 2 times` or `It would not have fired`.
 */
export function firingSentence(preview: LogWindows): string {
  switch (preview.firings) {
    case 0:
      return "It would not have fired in the last 24 hours";
    case 1:
      return "It would have fired once";
    default:
      return `It would have fired ${preview.firings} times`;
  }
}

/**
 * When the rule would have alerted, at most the last three times.
 *
 * @param firings - The runs.
 * @param windowSeconds - The length of one window: a run of one window is named by its start alone.
 * @returns For example `03:30–03:40 and 10:25`, or empty for none.
 */
export function firingTimes(firings: Firing[], windowSeconds: number): string {
  const shown = firings
    .slice(-3)
    .map((firing) =>
      Date.parse(firing.to) - Date.parse(firing.from) <= windowSeconds * 1000
        ? formatClock(firing.from)
        : `${formatClock(firing.from)}–${formatClock(firing.to)}`,
    );

  if (shown.length <= 1) {
    return shown[0] ?? "";
  }

  return `${shown.slice(0, -1).join(", ")} and ${shown.at(-1) ?? ""}`;
}
