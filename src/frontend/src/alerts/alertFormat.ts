import type { AlertDelivery, AlertDetails, AlertEvent, AlertSeverity } from "../api/types";
import type { ShellScene } from "../app/shellContext";
import { severityWord, formatRatio } from "../home/homeFormat";
import { formatClock } from "../logs/format";
import { localDay, shortDate } from "../time/zone";
import {
  alertTitle,
  containerName,
  downFor,
  formatDays,
  formatDiskShare,
  formatMeasure,
  notFillingDays,
  serverName,
} from "./ruleWords";
import { levelThresholds } from "./alertLevels";
import { isCatalogRule } from "./ruleCatalog";
import { findLogRule, formatLines, isLogRule } from "./logRules";

/** An error-rate alert, which always has its error-rate series. */
export type ErrorRateAlert = AlertDetails & { series: NonNullable<AlertDetails["series"]> };

/**
 * Whether an alert is an error-rate alert with its series.
 *
 * @param alert - The alert.
 * @returns True for an error-rate alert.
 */
export function isErrorRate(alert: AlertDetails): alert is ErrorRateAlert {
  return alert.rule === "error-rate" && alert.series !== null;
}

/*
 * Words of the alert details screen. Times are in the person's zone, like everywhere in Veyra. The same level words as the home:
 * critical (red), warning (amber), and advice (blue) (ADR 0061).
 */

/** The units a figure is written with, which must not be split from their number. */
const units = "d|h|min|s|ms|%|B|KB|MB|GB|TB|KiB|MiB|GiB|TiB";

/**
 * A text whose figures stay whole when it wraps: a number and its unit, and the parts of a length of time, are joined
 * by non-breaking spaces, so a title never ends a line with "1 d 23" and starts the next with "h".
 *
 * @param text - The text, for example an alert's title.
 * @returns The same words, with the spaces inside its figures kept from breaking.
 */
export function keepUnits(text: string): string {
  return text
    .replace(new RegExp(`(\\d) (?=(?:${units})(?![\\w]))`, "g"), "$1\u00a0")
    .replace(/(?<=\d\u00a0(?:d|h|min)) (?=\d)/g, "\u00a0");
}

/**
 * A length of time the way people say it.
 *
 * @param milliseconds - The length.
 * @returns For example `36 min`, `1 h 36 min`, or `2 d 3 h`.
 */
export function formatDuration(milliseconds: number): string {
  const minutes = Math.max(1, Math.round(milliseconds / 60_000));
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days > 0) {
    const rest = hours % 24;

    return rest === 0 ? `${days} d` : `${days} d ${rest} h`;
  }

  if (hours > 0) {
    const rest = minutes % 60;

    return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
  }

  return `${minutes} min`;
}

/**
 * The title of the screen.
 *
 * @param alert - The alert.
 * @returns For example `payments-gateway logs 21.6% errors`, or once resolved `checkout-web is back to p95 420 ms`.
 */
export function headline(alert: AlertDetails): string {
  if (!alert.resolvedAt) {
    return alertTitle(alert.rule, alert.block, alert.value, false);
  }

  const disk = `Disk ${alert.block.part ?? ""} on ${alert.block.name}`;

  if (isCatalogRule(alert.rule)) {
    return alertTitle(alert.rule, alert.block, alert.value, true);
  }

  if (isLogRule(alert.rule)) {
    return `${alertTitle(alert.rule, alert.block, alert.peak, true)}; back to ${formatLines(alert.value)}`;
  }

  switch (alert.rule) {
    case "latency-p95":
      return `${alert.block.name} is back to p95 ${formatMeasure(alert.rule, alert.value)}`;
    case "disk-space":
      return `${disk} is back to ${formatDiskShare(alert.value)} full`;
    case "disk-filling":
      return alert.value >= notFillingDays
        ? `${disk} is no longer filling`
        : `${disk} is full in ${formatDays(alert.value)} now`;
    case "error-rate":
      return `${alert.block.name} is back to ${formatRatio(alert.value)} errors`;
    case "container-restarts":
      return `${containerName(alert.block)} had no restart for 15 minutes`;
    case "container-memory":
      return `${containerName(alert.block)} is back to ${formatDiskShare(alert.value)} of its memory limit`;
    case "db-blocking":
      return `${serverName(alert.block.name)} has no blocked sessions`;
    case "db-deadlocks":
      return `${serverName(alert.block.name)} had no deadlock for 30 min`;
    case "db-long-query":
      return `${serverName(alert.block.name)}: the long query in ${alert.block.part ?? "the database"} ended`;
    case "db-backup-age":
      return `${serverName(alert.block.name)}: ${alert.block.part ?? "the database"} has a new full backup`;
    case "db-agent-job":
      return `${serverName(alert.block.name)}: SQL Agent job ${alert.block.part ?? ""} succeeded again`;
    case "job-failed":
      // A failed job's alert closes with its failure kept when the job had no run in 30 days (ADR 0059).
      return alert.value >= 1
        ? `${alert.block.name}: job ${alert.block.part ?? ""} had no run in 30 days`
        : `${alert.block.name}: job ${alert.block.part ?? ""} succeeded again`;
    case "agent-loss":
      return `The Veyra agent on ${alert.block.name} has lost nothing for 10 minutes`;
    case "agent-outdated":
      return `The Veyra agent on ${alert.block.name} is updated`;
    case "not-reporting":
      return `${alert.block.kind === "database" ? serverName(alert.block.name) : alert.block.name} reports again after ${formatMeasure(alert.rule, alert.peak)} silent`;
    case "uptime-down":
      return `${alert.block.name} is up again after ${downFor(alert.value)} down`;
    case "certificate-expiry":
      return `The certificate of ${alert.block.name} is renewed`;
    case "n-plus-one":
      return `${alert.block.name} no longer repeats the query: ${alert.block.part ?? ""}`;
    case "new-issue":
      return `${alert.block.name}: issue ${alert.block.part ?? ""} is resolved, ignored, or a day old`;
    case "db-connections":
      return `${serverName(alert.block.name)}: connections are back to ${formatDiskShare(alert.value)} of the maximum`;
    case "db-wraparound":
      return `${serverName(alert.block.name)}: ${alert.block.part ?? "the database"} is back to ${formatDiskShare(alert.value)} of transaction ID wraparound`;
  }
}

/**
 * The state chip above the title.
 *
 * @param alert - The alert.
 * @param now - The current time, for the age of an open alert.
 * @returns For example `Open for 36 min · critical`: how long it has been open, so that it is not read as the measure.
 */
export function stateLine(alert: AlertDetails, now: Date): string {
  const opened = new Date(alert.openedAt).getTime();

  if (alert.resolvedAt) {
    const lasted = formatDuration(new Date(alert.resolvedAt).getTime() - opened);

    return `Resolved · was ${severityWord(alert.worst)} · lasted ${lasted}`;
  }

  return `Open for ${formatDuration(now.getTime() - opened)} · ${severityWord(alert.severity)}`;
}

/**
 * When something happened, for a sentence, with its day when that is not the day of the reference (VEY-60).
 *
 * @param instant - When it happened.
 * @param reference - The day the reader thinks of, such as the alert's last check.
 * @returns For example `at 07:12` on the same day, or `on Nov 17 at 03:05`.
 */
export function atMoment(instant: string, reference: string): string {
  const clock = formatClock(instant);

  return localDay(instant) === localDay(reference) ? `at ${clock}` : `on ${shortDate(instant)} at ${clock}`;
}

/**
 * The sentence under the title: when each threshold was crossed, and when the alert clears or cleared.
 *
 * @param alert - The alert.
 * @returns One or two sentences.
 */
export function alertStory(alert: AlertDetails): string {
  const reference = alert.resolvedAt ?? alert.updatedAt;
  const where = alert.environment ? ` in the ${alert.environment} environment` : "";
  const crossings = alert.events
    .filter((event) => event.kind === "Opened" || event.kind === "Escalated")
    .map(
      (event) => `${formatMeasure(alert.rule, thresholdOf(alert, event.severity))} ${atMoment(event.at, reference)}`,
    );
  const minutes = Math.round(alert.windowSeconds / 60);
  const cleared = alert.resolvedAt ? atMoment(alert.resolvedAt, alert.openedAt) : null;

  if (isLogRule(alert.rule)) {
    const went = findLogRule(alert.rule)?.comparison === "below" ? "fell below" : "went above";
    const crossed = `It ${went} ${crossings.join(" and ")}${where ? `,${where}` : ""}.`;

    return cleared ? `${crossed} It cleared ${cleared}.` : crossed;
  }

  if (isCatalogRule(alert.rule)) {
    const crossed = `It crossed ${crossings.join(" and ")}${where ? `,${where}` : ""}.`;

    return cleared ? `${crossed} It cleared ${cleared}.` : crossed;
  }

  switch (alert.rule) {
    case "disk-filling": {
      if (cleared) {
        const how =
          alert.value >= notFillingDays
            ? "when the disk stopped filling"
            : "when the forecast moved past " + formatDays(alert.clearThreshold);

        return `The disk came within ${crossings.join(" and within ")} of full at the pace of its last day. It cleared ${cleared}, ${how}.`;
      }

      const ratio = alert.disk?.ratio ?? null;
      const growth = ratio !== null && alert.value > 0 ? ((1 - ratio) / alert.value) * 100 : null;
      const pace =
        ratio !== null && growth !== null
          ? `At the pace of the last day, ${alert.block.part ?? "the disk"} grows ${Number(growth.toFixed(1))} points a day and is ${formatDiskShare(ratio)} used now. `
          : "";

      return (
        `${pace}${levelsWithin(alert)} ` +
        `It clears once the forecast is beyond ${formatDays(alert.clearThreshold)} or the disk stops growing.`
      );
    }
    case "disk-space": {
      const rose = `The disk${where} went above ${crossings.join(" and above ")}.`;
      const below = formatDiskShare(clearsBelow(alert));

      if (cleared) {
        return `${rose} It cleared ${cleared}, below ${below}.`;
      }

      return easesTo(alert)
        ? `${rose} It eases to ${easesWord(alert)} below ${below} and clears below ${formatDiskShare(alert.clearThreshold)} in use.`
        : `${rose} It clears below ${below} in use.`;
    }
    case "latency-p95": {
      const rose = `The p95 of its requests${where} went above ${crossings.join(" and above ")}.`;
      const below = formatMeasure(alert.rule, clearsBelow(alert));

      return cleared
        ? `${rose} It cleared ${cleared}, below ${below}.`
        : `${rose} ${staysBelow(alert, (value) => formatMeasure(alert.rule, value), minutes)}`;
    }
    case "error-rate": {
      const rose = `The error rate${where} went above ${crossings.join(" and above ")}.`;
      const below = formatRatio(clearsBelow(alert));

      return cleared
        ? `${rose} It cleared ${cleared}, below ${below}.`
        : `${rose} ${staysBelow(alert, formatRatio, minutes)}`;
    }
    case "container-restarts": {
      const rose = `The container${where} restarted ${crossings.join(", then ")} in ${minutes} minutes.`;

      return cleared
        ? `${rose} It cleared ${cleared}.`
        : `${rose} It clears after ${minutes} minutes without a restart.`;
    }
    case "container-memory": {
      const rose = `The container${where} went above ${crossings.join(" and above ")} of its memory limit.`;
      const below = formatDiskShare(clearsBelow(alert));

      if (cleared) {
        return `${rose} It cleared ${cleared}, below ${below}.`;
      }

      return easesTo(alert)
        ? `${rose} It eases to ${easesWord(alert)} below ${below} and clears below ${formatDiskShare(alert.clearThreshold)}.`
        : `${rose} It clears below ${below}.`;
    }
    case "db-blocking": {
      const rose = `Sessions${where} stayed blocked for ${minutes} minutes: ${crossings.join(", then ")}.`;

      return cleared ? `${rose} It cleared ${cleared}.` : `${rose} It clears after 5 minutes with no blocked session.`;
    }
    case "db-deadlocks": {
      const rose = `The server${where} reached ${crossings.join(" and ")} in ${minutes} minutes.`;

      return cleared ? `${rose} It cleared ${cleared}.` : `${rose} It clears after 30 minutes without a deadlock.`;
    }
    case "db-long-query": {
      const rose = `A query in ${alert.block.part ?? "the database"}${where} ran past ${crossings.join(" and past ")}.`;

      return cleared
        ? `${rose} It cleared ${cleared}.`
        : `${rose} It clears once no query has run that long for 5 minutes.`;
    }
    case "db-backup-age": {
      const rose = `${alert.block.part ?? "The database"}${where} went without a full backup past ${crossings.join(" and past ")}.`;

      return cleared ? `${rose} A new backup cleared it ${cleared}.` : `${rose} The next full backup clears it.`;
    }
    case "n-plus-one": {
      const repeated = `${alert.block.name}${where} ran one database statement up to ${formatMeasure(alert.rule, alert.peak)}: ${alert.block.part ?? ""}.`;

      return cleared
        ? `${repeated} It cleared ${cleared}.`
        : `${repeated} It clears when a read of the newest traces finds the repeats gone.`;
    }
    case "new-issue": {
      const seen = `${alert.block.name}${where} has ${alert.peak >= 2 ? "an issue that came back after it was resolved" : "a new issue"}: ${alert.block.part ?? ""}.`;

      return cleared
        ? `${seen} It cleared ${cleared}.`
        : `${seen} It clears when the issue is resolved or ignored, or after a day.`;
    }
    case "uptime-down": {
      const down = `The check${where} failed as many times in a row as it allows.`;

      return cleared
        ? `${down} It was up again ${cleared}, after ${downFor(alert.value)} down.`
        : `${down} It clears at the check's first success.`;
    }
    case "certificate-expiry": {
      const soon = `The certificate came within ${crossings.join(" and within ")} of expiring.`;

      return cleared
        ? `${soon} It cleared ${cleared}, once renewed.`
        : `${soon} It clears once the certificate is renewed.`;
    }
    case "not-reporting": {
      const silent = `It${where} sent no figures for ${formatMeasure(alert.rule, alert.peak)} at the most.`;

      return cleared
        ? `${silent} It cleared ${cleared}, once figures arrived again.`
        : `${silent} It clears once figures arrive again; until then, its other alerts stay open.`;
    }
    case "agent-outdated": {
      const behind = `The Veyra agent${where} was ${formatMeasure(alert.rule, alert.peak)} the release this Veyra installs.`;

      return cleared
        ? `${behind} It cleared ${cleared}, once updated.`
        : `${behind} It clears once the agent is updated.`;
    }
    case "agent-loss": {
      const lost = `The Veyra agent${where} refused or dropped telemetry ${formatMeasure(alert.rule, alert.peak)} in ${minutes} minutes.`;

      return cleared ? `${lost} It cleared ${cleared}.` : `${lost} It clears after ${minutes} minutes without a loss.`;
    }
    case "db-agent-job": {
      const failed = `The last run of SQL Agent job ${alert.block.part ?? ""}${where} failed.`;

      return cleared ? `${failed} The next run succeeded ${cleared}.` : `${failed} The next successful run clears it.`;
    }
    case "job-failed": {
      const failed = `The latest finished run of job ${alert.block.part ?? ""}${where} failed.`;

      if (!cleared) {
        return `${failed} A later run that succeeds clears it.`;
      }

      return alert.value >= 1
        ? `${failed} The job had no run in 30 days, so the alert closed ${cleared}.`
        : `${failed} A later run succeeded ${cleared}.`;
    }
    case "db-connections":
    case "db-wraparound": {
      const rose =
        alert.rule === "db-connections"
          ? `Connections${where} went above ${crossings.join(" and above ")} of the server's maximum.`
          : `The oldest transaction ID of ${alert.block.part ?? "the database"}${where} went past ${crossings.join(" and past ")} of the wraparound limit.`;
      const below = formatDiskShare(clearsBelow(alert));

      if (cleared) {
        return `${rose} It cleared ${cleared}, below ${below}.`;
      }

      return easesTo(alert)
        ? `${rose} It eases to ${easesWord(alert)} below ${below} and clears below ${formatDiskShare(alert.clearThreshold)}.`
        : `${rose} It clears below ${below}.`;
    }
  }
}

/**
 * How an open alert ends: at the rule's lowest level it clears below its clear threshold; above it, it first eases to
 * the level below.
 *
 * @param alert - The open alert.
 * @param format - Writes a value in the rule's unit.
 * @param minutes - The rule's window.
 * @returns The sentence.
 */
function staysBelow(alert: AlertDetails, format: (value: number) => string, minutes: number): string {
  const span = `for ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;

  return easesTo(alert)
    ? `It eases to ${easesWord(alert)} below ${format(clearsBelow(alert))} and clears when it stays below ${format(alert.clearThreshold)} ${span}.`
    : `It clears when it stays below ${format(clearsBelow(alert))} ${span}.`;
}

/**
 * Where the alert's current level ends: the rule's lowest level clears at its clear threshold, and a higher level eases
 * at the same distance from its own threshold.
 *
 * @param alert - The alert.
 * @returns The value, in the rule's unit.
 */
export function clearsBelow(alert: AlertDetails): number {
  // Disk space, container memory, connections, and wraparound clear a number of points below their level, not a share
  // of it.
  if (
    alert.rule === "disk-space" ||
    alert.rule === "container-memory" ||
    alert.rule === "db-connections" ||
    alert.rule === "db-wraparound"
  ) {
    return alert.threshold - (lowestThreshold(alert) - alert.clearThreshold);
  }

  return alert.threshold * (alert.clearThreshold / lowestThreshold(alert));
}

/**
 * The threshold of a level, as the rule is set now.
 *
 * @param alert - The alert, with the rule's thresholds.
 * @param severity - Critical, warning, or advice.
 * @returns The value, in the rule's unit.
 */
export function thresholdOf(alert: AlertDetails, severity: AlertSeverity): number {
  return levelThresholds(alert).find((level) => level.severity === severity)?.threshold ?? alert.threshold;
}

/**
 * The rule's other levels than the alert's own, the lowest first, each with its threshold as the rule is set now.
 *
 * @param alert - The alert, with the rule's thresholds.
 * @returns For a critical latency alert, warning at 1 s; for a warning of a filling disk, advice and critical.
 */
export function otherThresholds(alert: AlertDetails): { severity: AlertSeverity; threshold: number }[] {
  return levelThresholds(alert).filter((level) => level.severity !== alert.severity);
}

/**
 * The rule's lowest threshold: where its first level starts, advice for a rule that has it, otherwise warning.
 *
 * @param alert - The alert, with the rule's thresholds.
 * @returns The value, in the rule's unit.
 */
function lowestThreshold(alert: AlertDetails): number {
  return levelThresholds(alert)[0]?.threshold ?? alert.threshold;
}

/**
 * The level an open alert eases to before it clears: the next lower level the rule has.
 *
 * @param alert - The alert.
 * @returns The level, or null when the alert is at the rule's lowest level and clears instead.
 */
export function easesTo(alert: AlertDetails): AlertSeverity | null {
  const levels = levelThresholds(alert);
  const at = levels.findIndex((level) => level.severity === alert.severity);

  return at > 0 ? (levels[at - 1]?.severity ?? null) : null;
}

/**
 * The word of the level an open alert eases to.
 *
 * @param alert - An alert that eases before it clears.
 * @returns For example `warning`.
 */
function easesWord(alert: AlertDetails): string {
  const lower = easesTo(alert);

  return lower ? severityWord(lower) : "";
}

/**
 * The thresholds of a days-left rule, the lowest level first, as one sentence.
 *
 * @param alert - The alert, with the rule's thresholds.
 * @returns For example `Advice within 14 days, warning within 3 days, critical within 1 day.`
 */
function levelsWithin(alert: AlertDetails): string {
  const sentence = levelThresholds(alert)
    .map(({ severity, threshold }) => `${severityWord(severity)} within ${formatDays(threshold)}`)
    .join(", ");

  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`;
}

/**
 * The title of a timeline entry.
 *
 * @param event - The change.
 * @returns For example `Opened as warning` or `Rose to critical`.
 */
export function eventTitle(event: AlertEvent): string {
  switch (event.kind) {
    case "Opened":
      return `Opened as ${severityWord(event.severity)}`;
    case "Escalated":
      return `Rose to ${severityWord(event.severity)}`;
    case "Eased":
      return `Eased to ${severityWord(event.severity)}`;
    case "Resolved":
      return "Resolved";
    case "Ignored":
      return event.by ? `Ignored by ${event.by}` : "Ignored";
  }
}

/** The tone of a message's tag: ok (green), wait (neutral), skip (neutral, not sent on purpose), or bad (red). */
export type DeliveryTone = "ok" | "wait" | "skip" | "bad";

/**
 * The short state of a message, for the tag beside it. A message waiting out its channel's wait says when it is due;
 * a skipped one is neutral, because nothing needed it (ADR 0064).
 *
 * @param delivery - The message.
 * @returns The words and their tone.
 */
export function deliveryTag(delivery: AlertDelivery): { text: string; tone: DeliveryTone } {
  switch (delivery.state) {
    case "Sent":
      return {
        text: delivery.lastStatus === null ? "sent" : `delivered · ${delivery.lastStatus}`,
        tone: "ok",
      };
    case "Failed":
      return { text: "failed", tone: "bad" };
    case "Skipped":
      return { text: "not sent", tone: "skip" };
    case "Pending":
      if (delivery.attempts > 0) {
        return { text: "retrying", tone: "bad" };
      }

      return delivery.nextAttemptAt
        ? { text: `due ${formatClock(delivery.nextAttemptAt)}`, tone: "wait" }
        : { text: "queued", tone: "wait" };
  }
}

/**
 * When a message happened, for its row: when it went, when it was last tried, or when it is or was due.
 *
 * @param delivery - The message.
 * @param fallback - The time of what caused it, for a message with none of those.
 * @returns The time, as ISO.
 */
export function deliveryAt(delivery: AlertDelivery, fallback: string): string {
  return delivery.sentAt ?? delivery.lastAttemptAt ?? delivery.nextAttemptAt ?? fallback;
}

/**
 * The line under a message that did not go through: what went wrong and what happens next, or why it was not sent.
 *
 * @param delivery - The message.
 * @returns The line, or null when there is nothing wrong to tell.
 */
export function deliveryNote(delivery: AlertDelivery): string | null {
  if (delivery.state === "Skipped") {
    return `Not sent: ${delivery.skipReason ?? "nothing needed it any more"}.`;
  }

  if (delivery.state === "Failed") {
    return `Gave up after ${delivery.attempts} tries: ${delivery.lastError ?? "unknown error"}.`;
  }

  if (delivery.state === "Pending" && delivery.attempts > 0) {
    const next = delivery.nextAttemptAt ? ` Next try ${formatClock(delivery.nextAttemptAt)}.` : "";

    return `Try ${delivery.attempts} failed: ${delivery.lastError ?? "unknown error"}.${next}`;
  }

  return null;
}

/**
 * The weather behind the screen: the alert's own, or clear skies once it resolved.
 *
 * @param alert - The alert.
 * @returns The scene.
 */
export function alertScene(alert: AlertDetails): ShellScene {
  if (alert.resolvedAt) {
    return "clear";
  }

  // Advice is a recommendation and does not count against health (ADR 0061), so its sky stays clear.
  switch (alert.severity) {
    case "Critical":
      return "storm";
    case "Warning":
      return "showers";
    case "Advice":
      return "clear";
  }
}
