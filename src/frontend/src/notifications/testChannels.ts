import type { ChannelDay, EmailServer, NotificationChannel } from "../api/types";

/*
 * Channels for tests and the e2e run, matching the VEY-18 mockups: a busy Slack webhook, an on-call email, a failing
 * incident bot, and a paused weekend list. The webhooks were moved over as every alert, at once (ADR 0064); the emails
 * hear one message per incident, and the on-call one skipped three blips. The weekend list is the DBA team's, for
 * databases and jobs, quiet at night and at weekends (ADR 0065); the others are for everyone, about every area.
 */

/** Fourteen days ending on 10 November 2026, with the given sent, failed, and skipped counts per day. */
function days(sent: number[], failed: number[] = [], skipped: number[] = []): ChannelDay[] {
  return Array.from({ length: 14 }, (_, index) => ({
    day: new Date(Date.UTC(2026, 10, 10 - 13 + index)).toISOString().slice(0, 10),
    sent: sent[index] ?? 0,
    failed: failed[index] ?? 0,
    skipped: skipped[index] ?? 0,
  }));
}

/** How a webhook moved over from before ADR 0064 is told: every alert, at once, never reminded. */
const everyAlert = {
  send: "Alert" as const,
  waitCriticalMinutes: 0 as const,
  waitWarningMinutes: 0 as const,
  remindHours: 0 as const,
};

/** How a new channel, and an email moved over, is told: per incident, waiting 2 and 5 minutes, reminded every 4 hours. */
const perIncident = {
  send: "Incident" as const,
  waitCriticalMinutes: 2 as const,
  waitWarningMinutes: 5 as const,
  remindHours: 4 as const,
};

const base = {
  createdAt: "2026-11-01T08:00:00Z",
  updatedAt: "2026-11-01T08:00:00Z",
  sendCritical: true,
  sendWarning: true,
  sendResolved: true,
  sendDigest: false,
  enabled: true,
  audience: { team: null },
  teamName: null,
  areas: [],
  quietHours: null,
};

/** A busy Slack webhook. */
export const opsAlerts: NotificationChannel = {
  ...base,
  ...everyAlert,
  id: "c1",
  name: "#ops-alerts",
  kind: "Webhook",
  webhookUrlHint: "https://hooks.slack.com/services/T0…",
  emailRecipients: null,
  activity: {
    days: days([3, 2, 0, 0, 4, 3, 0, 2, 0, 0, 5, 4, 0, 0]),
    sent: 23,
    failed: 0,
    lastAttemptAt: "2026-11-10T07:01:01Z",
    lastError: null,
    lastStatus: 204,
    nextAttemptAt: null,
  },
};

/** A webhook that keeps timing out. */
export const incidentBot: NotificationChannel = {
  ...base,
  ...everyAlert,
  id: "c3",
  name: "Incident bot",
  kind: "Webhook",
  sendWarning: false,
  sendResolved: false,
  webhookUrlHint: "https://bot.internal.example/veyra",
  emailRecipients: null,
  activity: {
    days: days([1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3]),
    sent: 2,
    failed: 3,
    lastAttemptAt: "2026-11-10T07:04:12Z",
    lastError: "Timed out after 10 s",
    lastStatus: null,
    nextAttemptAt: "2026-11-10T07:12:00Z",
  },
};

/** The on-call email. */
export const onCall: NotificationChannel = {
  ...base,
  ...perIncident,
  id: "c2",
  name: "On-call",
  kind: "Email",
  sendWarning: false,
  sendDigest: true,
  webhookUrlHint: null,
  emailRecipients: ["oncall@example.com", "lead@example.com"],
  activity: {
    days: days([0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 2, 3, 0, 0], [], [0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0]),
    sent: 6,
    failed: 0,
    lastAttemptAt: "2026-11-10T07:01:02Z",
    lastError: null,
    lastStatus: null,
    nextAttemptAt: null,
  },
};

/** A paused email list. */
export const weekendTeam: NotificationChannel = {
  ...base,
  ...perIncident,
  id: "c4",
  name: "Weekend team",
  kind: "Email",
  enabled: false,
  sendWarning: false,
  audience: { team: "team-dba" },
  teamName: "DBA",
  areas: ["Databases", "Jobs"],
  quietHours: { from: "22:00", until: "07:00", timeZone: "Europe/Berlin", weekends: true },
  webhookUrlHint: null,
  emailRecipients: ["weekend@example.com"],
  activity: {
    days: days([]),
    sent: 0,
    failed: 0,
    lastAttemptAt: null,
    lastError: null,
    lastStatus: null,
    nextAttemptAt: null,
  },
};

/** The four channels of the mockup, in the order the API lists them. */
export const channels: NotificationChannel[] = [opsAlerts, incidentBot, onCall, weekendTeam];

/** An SMTP server that is set up. */
export const emailServer: EmailServer = {
  configured: true,
  host: "smtp.example.com",
  port: 587,
  security: "StartTls",
  from: "veyra@example.com",
};
