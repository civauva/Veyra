import type { AlertDetails, AlertEvent } from "../api/types";
import type { Lead, TimeChange, TimeGuide, TimePick } from "../ui/instruments";
import { severityWord } from "../home/homeFormat";
import { formatDuration } from "./alertFormat";
import { levelThresholds, levelTone } from "./alertLevels";

/*
 * What the three alert charts share on the shared time chart (ADR 0058): the alert's changes and its peak as marked
 * changes, each leading where it stands for more; the time it was open as a shaded window; and its thresholds as
 * zones tinted from each level up, labelled on the chart (VEY-236).
 */

/** A window of the chart, as ISO instants. */
export interface ChartWindow {
  /** Its start. */
  from: string;
  /** Its end. */
  to: string;
}

/** Whether a moment falls inside a window; a change outside the chart is not marked on it. */
function inside(at: string, window: ChartWindow): boolean {
  const moment = Date.parse(at);

  return moment >= Date.parse(window.from) && moment <= Date.parse(window.to);
}

/** A change of the alert in a word or two, as its mark says it. */
function changeWord(event: AlertEvent): string {
  switch (event.kind) {
    case "Opened":
      return "opened";
    case "Resolved":
      return "resolved";
    case "Ignored":
      return "ignored";
    default:
      return severityWord(event.severity);
  }
}

/**
 * The alert's changes and its peak, as changes marked on its chart: when it opened, rose to a higher level, resolved, or
 * was ignored, and its peak with its value. Easing back to a lower level is left out, as the chart's line shows it. Each leads
 * to what was happening at that moment, as the logs of that minute.
 *
 * @param alert - The alert.
 * @param window - The chart's window; changes outside it are left out.
 * @param lead - Where a change at a moment leads.
 * @param peakWords - The peak in words, as `peak 21.6%`; left out for no peak mark.
 * @returns The changes, oldest first.
 */
export function alertChanges(
  alert: AlertDetails,
  window: ChartWindow,
  lead: (at: string) => Lead | null,
  peakWords?: string,
): TimeChange[] {
  const changes: TimeChange[] = alert.events
    .filter((event) => event.kind !== "Eased" && inside(event.at, window))
    .map((event) => ({ at: event.at, label: changeWord(event), lead: lead(event.at) }));

  if (peakWords && alert.peakAt && inside(alert.peakAt, window)) {
    changes.push({ at: alert.peakAt, label: peakWords, lead: lead(alert.peakAt) });
  }

  return sharedMarks(
    changes.sort((one, other) => Date.parse(one.at) - Date.parse(other.at)),
    window,
  );
}

/** How near two changes may lie, as a share of the chart's span, before their labels would cover each other. */
const nearShare = 0.06;

/**
 * Changes so close on the chart that their labels would cover each other share one mark, as "opened · warning". The
 * mark stands at the first of them and leads where the first leads, which is the minute the others followed.
 *
 * @param changes - The changes, oldest first.
 * @param window - The chart's window, whose span says how near is too near.
 * @returns The changes, near ones joined.
 */
function sharedMarks(changes: TimeChange[], window: ChartWindow): TimeChange[] {
  const near = (Date.parse(window.to) - Date.parse(window.from)) * nearShare;
  const marks: TimeChange[] = [];

  for (const change of changes) {
    const last = marks.at(-1);

    if (last && Date.parse(change.at) - Date.parse(last.at) < near) {
      marks[marks.length - 1] = { ...last, label: `${last.label} · ${change.label}` };
    } else {
      marks.push(change);
    }
  }

  return marks;
}

/**
 * The time the alert was open, shaded on its chart: from when it opened to when it resolved, or to the chart's end.
 *
 * @param alert - The alert.
 * @param window - The chart's window.
 * @returns The shaded window, inside the chart; null when the alert was open at no time of it.
 */
export function openShade(alert: AlertDetails, window: ChartWindow): (TimePick & { label: string }) | null {
  const from = Math.max(Date.parse(alert.openedAt), Date.parse(window.from));
  const to = Math.min(Date.parse(alert.resolvedAt ?? window.to), Date.parse(window.to));

  if (!(to > from)) {
    return null;
  }

  return {
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    label: alert.resolvedAt ? "While the alert was open" : "Since the alert opened",
  };
}

/**
 * A rule's levels as zones of a time chart (VEY-236): each tints the plot from it up to the next, labelled with its word
 * and value, lowest first. They are drawn, not series, so the legend and the readout name only what was measured.
 *
 * @param alert - The alert, whose rule's thresholds they are.
 * @param format - Formats a threshold in the chart's unit.
 * @param below - Whether the rule alerts below its levels, as a log rule on fewer lines does: each zone then runs
 *   down from its level.
 * @returns The guides, lowest level first.
 */
export function thresholdGuides(alert: AlertDetails, format: (value: number) => string, below = false): TimeGuide[] {
  return levelThresholds(alert)
    .sort((one, other) => one.threshold - other.threshold)
    .map(({ severity, threshold }) => ({
      value: threshold,
      label: `${severityWord(severity)} ${format(threshold)}`,
      tone: levelTone(severity),
      ...(below ? { zone: "below" as const } : {}),
    }));
}

/**
 * What an alert's chart says, in one sentence (VEY-236): where the value is now against the rule's levels, and how long
 * it was above the worst level it reached in the time shown. Null without values, or for a rule whose levels fall, as
 * the sentence reads them rising.
 *
 * @param alert - The alert, whose rule's thresholds they are.
 * @param points - The chart's moments, oldest first, evenly apart.
 * @param format - Formats a value in the chart's unit.
 * @returns The sentence, or null.
 */
export function levelStory(
  alert: AlertDetails,
  points: { at: string; value: number | null }[],
  format: (value: number) => string,
): string | null {
  const measured = points.flatMap((point) => (point.value === null ? [] : [point.value]));
  const now = measured.at(-1);
  const levels = levelThresholds(alert);
  const lowest = levels[0];

  if (
    now === undefined ||
    !lowest ||
    levels.some((level, index) => index > 0 && level.threshold < (levels[index - 1]?.threshold ?? 0))
  ) {
    return null;
  }

  const step = points.length > 1 ? Date.parse(points[1]?.at ?? "") - Date.parse(points[0]?.at ?? "") : 60_000;
  const shown = formatDuration(points.length * step);
  const word = (level: { severity: AlertDetails["severity"]; threshold: number }) =>
    `${severityWord(level.severity)} ${format(level.threshold)}`;
  const nowAt = [...levels].reverse().find((level) => now >= level.threshold);
  const worst = [...levels].reverse().find((level) => measured.some((value) => value >= level.threshold));
  const head = `Now ${format(now)}, ${nowAt ? `above ${word(nowAt)}` : `under ${word(lowest)}`}`;

  if (!worst) {
    return `${head} the whole time shown.`;
  }

  const above = measured.filter((value) => value >= worst.threshold).length * step;
  const which = nowAt === worst ? "it" : severityWord(worst.severity);

  return `${head}. Above ${which} for ${formatDuration(above)} of the ${shown} shown.`;
}
