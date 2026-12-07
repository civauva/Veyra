import type { AlertBlock, AlertDetails, AlertSeverity } from "../api/types";
import { formatBytes, severityWord } from "../home/homeFormat";
import { formatClock } from "../logs/format";
import { shortDate } from "../time/zone";
import { atMoment, formatDuration, otherThresholds } from "./alertFormat";
import { levelTone } from "./alertLevels";
import { flagWords, isCatalogRule, isFlagRule, type CatalogRuleId } from "./ruleCatalog";
import {
  containerName,
  containerPath,
  databasePath,
  formatDays,
  formatDiskShare,
  formatMeasure,
  formatThreshold,
  ruleMeasures,
  ruleSentence,
  serverName,
} from "./ruleWords";

/*
 * An alert's figures and state as a strip of figures tells them (ADR 0029): the words of every look, from the alert
 * the server sent. A disk alert tells its disk; any other its measure now, its peak, and its threshold.
 */

/** One figure of an alert. */
export interface AlertFigure {
  /** Its name. */
  label: string;
  /** The figure, worded. */
  value: string;
  /** The line under it. */
  detail: string;
  /** What it shows, for its question mark. */
  help: string;
  /** The frame of the measure while the alert is open: red when critical, amber at warning, none for advice. */
  tone?: "warn" | "bad";
  /** Whether only the Advanced view shows it; Simple keeps the state and how long (VEY-88). */
  advanced?: boolean;
}

/**
 * The figures of an alert, chosen by what it is about: a filling disk its use, growth, and the day it is full; any
 * other alert its measure now or at the end, its peak, its threshold, and how long it has been open.
 *
 * @param alert - The alert.
 * @returns Four figures.
 */
export function alertFigures(alert: AlertDetails): AlertFigure[] {
  const open = alert.resolvedAt === null;
  const tone = open ? measureTone(alert.severity) : undefined;
  const others = otherThresholds(alert).map(
    ({ severity, threshold }) => `${severityWord(severity)} ${formatThreshold(alert.rule, threshold)}`,
  );
  const threshold: AlertFigure = {
    advanced: true,
    label: "Threshold",
    value: formatMeasure(alert.rule, alert.threshold),
    detail: [severityWord(alert.severity), ...others].join(" · "),
    help: `${ruleSentence(alert.rule, alert.severity, alert.threshold, alert.windowSeconds)} Admins change the levels on the Settings screen.`,
  };

  if (alert.disk) {
    const { disk } = alert;
    const filling = disk.daysUntilFull !== null && disk.daysUntilFull > 0;
    const growth = disk.ratio !== null && filling ? ((1 - disk.ratio) / (disk.daysUntilFull ?? 1)) * 100 : null;
    const fullOn = filling ? shortDate(Date.parse(alert.updatedAt) + (disk.daysUntilFull ?? 0) * 86_400_000) : null;

    return [
      {
        label: "Used now",
        value: disk.ratio === null ? "—" : formatDiskShare(disk.ratio),
        detail:
          disk.usedBytes !== null && disk.totalBytes !== null
            ? `${formatBytes(disk.usedBytes)} of ${formatBytes(disk.totalBytes)}`
            : "not reported now",
        help: `How much of ${disk.mountpoint} is in use now, of its size.`,
        tone,
      },
      {
        advanced: true,
        label: "Growing",
        value: growth === null ? "not filling" : `${Number(growth.toFixed(1))} pt a day`,
        detail: "at the pace of the last day",
        help: "By how many percentage points of the disk its use grew in the last day. The forecast assumes it keeps that pace.",
      },
      {
        label: "Full in",
        value: disk.daysUntilFull === null ? "not filling" : formatDays(disk.daysUntilFull),
        detail: fullOn ? `${fullOn}, at this pace` : "at the pace of the last day",
        help: "When the disk is full if it keeps filling at the pace of its last day. The rule judges this against its thresholds.",
        tone,
      },
      threshold,
    ];
  }

  const minutes = Math.round(alert.windowSeconds / 60);
  const end = alert.resolvedAt ?? alert.updatedAt;

  if (isCatalogRule(alert.rule) && isFlagRule(alert.rule)) {
    return flagFigures(alert, alert.rule, open, tone, end);
  }

  return [
    {
      label: open ? "Now" : "At the end",
      value: formatMeasure(alert.rule, alert.value),
      detail: minutes > 0 ? `over the last ${minutes} min` : `checked ${atMoment(alert.updatedAt, alert.updatedAt)}`,
      help: `${open ? "The value the rule measured at its last check." : "The last value the rule measured before the alert resolved."} It measures: ${ruleMeasures(alert.rule, alert.windowSeconds)}`,
      tone,
    },
    {
      advanced: true,
      label: "Peak",
      value: formatMeasure(alert.rule, alert.peak),
      detail: alert.peakAt ? atMoment(alert.peakAt, alert.updatedAt) : "time not recorded",
      help: `The worst the measure has been while the alert was open${alert.lowerIsWorse ? ", here its lowest" : ""}, and when it was measured.`,
    },
    threshold,
    {
      label: open ? "Open for" : "Lasted",
      value: formatDuration(Date.parse(end) - Date.parse(alert.openedAt)),
      detail: open ? `since ${formatClock(alert.openedAt)}` : `${formatClock(alert.openedAt)}–${formatClock(end)}`,
      help: open
        ? "How long the alert has been open, to its last check. It resolves by itself once the measure is back under its threshold."
        : "How long the alert was open, from when it opened to when it resolved.",
    },
  ];
}

/**
 * An alert's state in a pill.
 *
 * @param alert - The alert.
 * @returns The words, and the tone: red when critical, amber at warning, blue for advice, grey once resolved or ignored.
 */
export function alertState(alert: AlertDetails): { words: string; tone: "bad" | "warn" | "advice" | "off" } {
  if (alert.resolvedAt !== null) {
    return { words: alert.events.at(-1)?.kind === "Ignored" ? "Ignored" : "Resolved", tone: "off" };
  }

  return { words: `${alert.severity} · open`, tone: levelTone(alert.severity) };
}

/**
 * The frame of an open alert's measure: Advice is a recommendation and leaves it unframed (ADR 0061).
 *
 * @param severity - The alert's level.
 * @returns Red when critical, amber at warning, none for advice.
 */
function measureTone(severity: AlertSeverity): "bad" | "warn" | undefined {
  switch (severity) {
    case "Critical":
      return "bad";
    case "Warning":
      return "warn";
    case "Advice":
      return undefined;
  }
}

/**
 * Where an alert's block is shown, and the words of a link to it.
 *
 * @param block - The block the alert is about.
 * @returns The path and the link's words.
 */
export function blockLink(block: AlertBlock): { to: string; label: string } {
  switch (block.kind) {
    case "database":
      return { to: databasePath(block.name), label: `Open ${serverName(block.name)}` };
    case "container":
      return { to: containerPath(block), label: `Open ${containerName(block)}` };
    case "host":
      return { to: `/hosts/${encodeURIComponent(block.name)}`, label: `Open host ${block.name}` };
    case "check":
      return { to: `/checks?q=${encodeURIComponent(block.name)}`, label: `Open the uptime check ${block.name}` };
    default:
      return { to: `/services/${encodeURIComponent(block.name)}`, label: `Open ${block.name}` };
  }
}

/**
 * Where a failed job's alert leads (ADR 0059): the Runs of the job's own page, by the id the server gives it. An alert
 * without the id, such as one read from an older server, leads to the Jobs list, found by the job's name. Either
 * shows the runs from a day before the alert opened, so the failed run and the ones before it are in view, to five
 * minutes after its last check or its end, as the alert's traces do.
 *
 * @param alert - The alert: its rule, what it is about, its job's id, and its times.
 * @returns The path and the link's words; null for an alert of another rule, or without a job.
 */
export function jobLink(
  alert: Pick<AlertDetails, "rule" | "block" | "jobId" | "openedAt" | "updatedAt" | "resolvedAt">,
): { to: string; label: string } | null {
  if (alert.rule !== "job-failed" || !alert.block.part) {
    return null;
  }

  const range = new URLSearchParams({
    from: new Date(Date.parse(alert.openedAt) - 24 * 3_600_000).toISOString(),
    to: new Date(Date.parse(alert.resolvedAt ?? alert.updatedAt) + 5 * 60_000).toISOString(),
  }).toString();

  return {
    to: alert.jobId
      ? `/jobs/${encodeURIComponent(alert.jobId)}/runs?${range}`
      : `/jobs?${new URLSearchParams({ q: alert.block.part }).toString()}&${range}`,
    label: `Open the job ${alert.block.part}`,
  };
}

/**
 * The figures of a yes-or-no rule, such as SQL Server Agent stopped (VEY-86). Such a rule has no amount, peak, or
 * threshold to show, only a state: what it is now or was at the end, in the rule's own words, when the trouble began,
 * when it was back to normal, and how long it lasted.
 *
 * @param alert - The alert.
 * @param rule - Its yes-or-no rule.
 * @param open - Whether it is still open.
 * @param tone - Its tone while open.
 * @param end - When it resolved, or its last check.
 * @returns Four figures.
 */
function flagFigures(
  alert: AlertDetails,
  rule: CatalogRuleId,
  open: boolean,
  tone: AlertFigure["tone"],
  end: string,
): AlertFigure[] {
  const words = flagWords(rule);

  return [
    {
      label: open ? "Now" : "At the end",
      value: alert.value >= 1 ? words.on : words.off,
      detail: `checked ${atMoment(alert.updatedAt, alert.updatedAt)}`,
      help: `${open ? "What the rule found at its last check." : "What the rule found when the alert resolved."} It checks: ${ruleMeasures(alert.rule, alert.windowSeconds)}`,
      tone: open && alert.value >= 1 ? tone : undefined,
    },
    {
      advanced: true,
      label: open ? "Since" : "Began",
      value: formatClock(alert.openedAt),
      detail: words.on,
      help: `When the rule first found it ${words.on.toLowerCase()}, and opened the alert as a ${severityWord(alert.severity)}.`,
    },
    {
      advanced: true,
      label: "Back to normal",
      value: alert.resolvedAt ? formatClock(alert.resolvedAt) : "not yet",
      detail: alert.resolvedAt ? words.off : `still ${words.on.toLowerCase()}`,
      help: "When a check found it back to normal, which resolved the alert by itself. The rule checks every 30 seconds.",
    },
    {
      label: open ? "Open for" : "Lasted",
      value: formatDuration(Date.parse(end) - Date.parse(alert.openedAt)),
      detail: open ? `since ${formatClock(alert.openedAt)}` : `${formatClock(alert.openedAt)}–${formatClock(end)}`,
      help: open
        ? "How long the alert has been open, to its last check."
        : "How long the alert was open, from when it opened to when it resolved.",
    },
  ];
}
