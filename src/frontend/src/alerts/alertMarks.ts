import type { AlertDetails, AlertEvent, AlertSeverity } from "../api/types";
import type { Lead, TimeChange, TimePick, TimePoint, TimeSeries } from "../ui/instruments";
import { severityWord } from "../home/homeFormat";
import { levelThresholds } from "./alertLevels";

/*
 * What the three alert charts share on the shared time chart (ADR 0058): the alert's changes and its peak as marked
 * changes, each leading where it stands for more; the time it was open as a shaded window; and its thresholds as
 * dashed lines whose values the readout shows.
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
 * The rule's levels as dashed lines along the chart's moments, so the readout says them too: critical red, warning
 * amber, and advice blue for a rule that has it (ADR 0061).
 *
 * @param alert - The alert, with its levels.
 * @param moments - The chart's moments.
 * @returns The critical line, then the warning line, then the advice line.
 */
export function thresholdSeries(alert: AlertDetails, moments: string[]): TimeSeries[] {
  const flat = (value: number): TimePoint[] => moments.map((at) => ({ at, value }));

  const colors: Record<AlertSeverity, string> = {
    Critical: "var(--error-fg)",
    Warning: "var(--warning-fg)",
    Advice: "var(--advice-fg)",
  };

  return levelThresholds(alert)
    .reverse()
    .map(({ severity, threshold }) => ({
      name: severityWord(severity),
      color: colors[severity],
      dashed: true,
      points: flat(threshold),
    }));
}
