import type {
  ChannelArea,
  ChannelInput,
  ChannelRemindHours,
  ChannelSendMode,
  ChannelWaitMinutes,
  NotificationChannel,
  SendResult,
} from "../api/types";
import { formatClock } from "../logs/format";

/*
 * Words of the Notifications screen. Times are in the person's zone, like everywhere in Veyra.
 */

/**
 * The line under a channel's name: where it sends.
 *
 * @param channel - The channel.
 * @returns The webhook's hint or the email addresses.
 */
export function channelTarget(channel: NotificationChannel): string {
  return channel.kind === "Webhook"
    ? `Webhook · ${channel.webhookUrlHint ?? ""}`
    : `Email · ${(channel.emailRecipients ?? []).join(", ")}`;
}

/** The waits a channel may keep before sending a level (ADR 0064). */
export const waitChoices: readonly ChannelWaitMinutes[] = [0, 2, 5, 15];

/** How often a channel may be reminded of an unacknowledged Critical incident (ADR 0064). */
export const remindChoices: readonly ChannelRemindHours[] = [0, 1, 4, 12, 24];

/**
 * A wait, as its choice is named.
 *
 * @param minutes - The wait.
 * @returns `Now` for none, otherwise for example `5 min`.
 */
export function waitWords(minutes: ChannelWaitMinutes): string {
  return minutes === 0 ? "Now" : `${minutes} min`;
}

/**
 * A reminder interval, as its choice is named.
 *
 * @param hours - The interval.
 * @returns `Never` for none, otherwise for example `4 h`.
 */
export function remindWords(hours: ChannelRemindHours): string {
  return hours === 0 ? "Never" : `${hours} h`;
}

/**
 * How a channel is told, in one line for its card (ADR 0064): per incident or every alert, the wait of each level it
 * takes, and, per incident with Critical, its reminders.
 *
 * @param channel - The channel.
 * @returns For example `Per incident · Critical after 2 min · Warning after 5 min · reminds every 4 h`.
 */
export function sendSummary(channel: NotificationChannel): string {
  const after = (minutes: ChannelWaitMinutes) => (minutes === 0 ? "at once" : `after ${minutes} min`);
  const parts = [channel.send === "Incident" ? "Per incident" : "Every alert"];

  if (channel.sendCritical) {
    parts.push(`Critical ${after(channel.waitCriticalMinutes)}`);
  }

  if (channel.sendWarning) {
    parts.push(`Warning ${after(channel.waitWarningMinutes)}`);
  }

  // Reminders are about Critical incidents, so a channel set to every alert, or without Critical, has none to name.
  if (channel.send === "Incident" && channel.sendCritical) {
    parts.push(channel.remindHours === 0 ? "no reminders" : `reminds every ${channel.remindHours} h`);
  }

  return parts.join(" · ");
}

/** The areas a channel may take, in the order the editor offers them, each with what it covers (ADR 0065). */
export const areaChoices: readonly { area: ChannelArea; covers: string }[] = [
  { area: "Services", covers: "Alerts on services, except jobs'" },
  { area: "Databases", covers: "Alerts on database servers, except SQL Agent jobs'" },
  { area: "Hosts", covers: "Alerts on hosts and their disks" },
  { area: "Containers", covers: "Alerts on containers" },
  { area: "Uptime", covers: "Uptime checks that are down, and certificates that expire" },
  { area: "Jobs", covers: "Failed job runs and SQL Agent jobs" },
  { area: "Veyra", covers: "Veyra's own: an agent that lost its telemetry" },
];

/**
 * Who a channel is for, which areas it takes, and its quiet hours, in one short line for its card (ADR 0065).
 *
 * @param channel - The channel.
 * @returns For example `For DBA · Databases, Jobs · quiet 22:00–07:00 Europe/Berlin and weekends` or
 *   `For everyone · every area`.
 */
export function audienceSummary(channel: NotificationChannel): string {
  const who =
    channel.audience.team === null
      ? "For everyone"
      : channel.teamName === null
        ? "For a deleted team"
        : `For ${channel.teamName}`;
  const parts = [who, channel.areas.length === 0 ? "every area" : channel.areas.join(", ")];
  const quiet = channel.quietHours;

  if (quiet) {
    parts.push(`quiet ${quiet.from}–${quiet.until} ${quiet.timeZone}${quiet.weekends ? " and weekends" : ""}`);
  }

  return parts.join(" · ");
}

/**
 * How many messages a channel skipped over its days: not sent because nothing needed them (ADR 0064).
 *
 * @param channel - The channel.
 * @returns The count.
 */
export function skippedOf(channel: NotificationChannel): number {
  return channel.activity.days.reduce((total, day) => total + day.skipped, 0);
}

/**
 * The summary under a channel's activity bars. Skipped messages are counted apart, and only when there were any.
 *
 * @param channel - The channel.
 * @returns For example `14 days · 23 sent, 0 failed` or `14 days · 6 sent, 0 failed, 3 skipped`.
 */
export function activitySummary(channel: NotificationChannel): string {
  const { sent, failed, days } = channel.activity;
  const skipped = skippedOf(channel);

  return `${days.length} days · ${sent} sent, ${failed} failed${skipped > 0 ? `, ${skipped} skipped` : ""}`;
}

/**
 * The most recent try, for the right of the summary.
 *
 * @param channel - The channel.
 * @returns For example `Last 07:01 · 204`, `Next try 07:12`, or null when it never sent.
 */
export function lastTry(channel: NotificationChannel): string | null {
  const { lastAttemptAt, lastError, lastStatus, nextAttemptAt } = channel.activity;

  if (lastError && nextAttemptAt) {
    return `Next try ${formatClock(nextAttemptAt)}`;
  }

  if (!lastAttemptAt) {
    return null;
  }

  const result = lastError ? "failed" : lastStatus === null ? "sent" : String(lastStatus);

  return `Last ${formatClock(lastAttemptAt)} · ${result}`;
}

/**
 * The result of a test message, as a short sentence.
 *
 * @param result - How the test went.
 * @returns For example `Test delivered (204).` or the reason it failed.
 */
export function testOutcome(result: SendResult): string {
  if (result.succeeded) {
    return result.status === null ? "Test sent." : `Test delivered (${result.status}).`;
  }

  return `Test failed: ${result.error ?? "unknown error"}.`;
}

/**
 * Splits what was typed into the recipients box: one address per line, or separated by commas or semicolons.
 *
 * @param text - The box's text.
 * @returns The addresses, trimmed, without empty entries.
 */
export function parseRecipients(text: string): string[] {
  return text
    .split(/[\n,;]+/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

/**
 * The input that changes only whether a channel is switched on, keeping everything else, the stored URL included.
 *
 * @param channel - The channel.
 * @param enabled - Whether it should be on.
 * @returns The input for `PUT /api/v1/notification-channels/{id}`.
 */
export function toggledInput(channel: NotificationChannel, enabled: boolean): ChannelInput {
  return {
    name: channel.name,
    kind: channel.kind,
    enabled,
    sendCritical: channel.sendCritical,
    sendWarning: channel.sendWarning,
    sendResolved: channel.sendResolved,
    webhookUrl: null,
    emailRecipients: channel.emailRecipients,
    sendDigest: channel.sendDigest,
    send: channel.send,
    waitCriticalMinutes: channel.waitCriticalMinutes,
    waitWarningMinutes: channel.waitWarningMinutes,
    remindHours: channel.remindHours,
    audience: channel.audience,
    areas: channel.areas,
    quietHours: channel.quietHours,
  };
}

/**
 * The JSON a webhook receives, for the preview beside the form: an incident document for a channel set to per
 * incident, an alert document for one set to every alert (ADR 0064).
 *
 * @param publicHost - The address Veyra links to, shown in the sample.
 * @param send - How the channel is told.
 * @returns The JSON, indented.
 */
export function samplePayload(publicHost: string, send: ChannelSendMode): string {
  if (send === "Incident") {
    const url = `${publicHost}/incidents/0193a2b4-…`;

    return JSON.stringify(
      {
        version: 2,
        event: "incident.opened",
        text: "Critical: INC-42 payments-gateway logs 6.2% errors, and 2 more (production)",
        incident: {
          id: "0193a2b4-…",
          key: "INC-42",
          title: "payments-gateway logs 6.2% errors",
          severity: "critical",
          state: "open",
          environment: "production",
          openedAt: "2026-11-10T06:58:00+00:00",
          acknowledgedBy: null,
          resolvedAt: null,
          url,
          acknowledgeUrl: `${url}?act=acknowledge`,
          ignoreUrl: `${url}?act=ignore`,
        },
        alerts: ["… each open alert, as in an alert document"],
      },
      null,
      2,
    );
  }

  return JSON.stringify(
    {
      version: 2,
      event: "escalated",
      text: "Now critical: payments-gateway logs 6.2% errors (production)",
      alert: {
        id: "0193a2b4-…",
        rule: "error-rate",
        severity: "critical",
        service: "payments-gateway",
        environment: "production",
        value: 0.062,
        threshold: 0.05,
        peak: 0.062,
        windowSeconds: 300,
        openedAt: "2026-11-10T06:58:00+00:00",
        resolvedAt: null,
        url: `${publicHost}/alerts/0193a2b4-…`,
      },
    },
    null,
    2,
  );
}
