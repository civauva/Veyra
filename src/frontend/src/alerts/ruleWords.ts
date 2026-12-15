import type { AlertListItem, AlertRule, AlertSeverity, BlockKind } from "../api/types";
import { formatRatio, severityWord } from "../home/homeFormat";
import { formatSeconds, formatSpan } from "../metrics/metricFormat";
import {
  catalogMeasures,
  catalogName,
  catalogRuleIds,
  catalogSentence,
  catalogSummary,
  catalogTitle,
  catalogValue,
  isCatalogRule,
} from "./ruleCatalog";
import { displayNameOf, takesDisplayName } from "../things/useDisplayNames";
import {
  comparisonWords,
  findLogRule,
  formatLines,
  isLogRule,
  logRuleMeasures,
  logRuleName,
  logRuleSentence,
  logRuleSummary,
  logRuleTitle,
} from "./logRules";

/*
 * Words of the built-in alert rules (ADR 0012), shared by the home, the Alerts screen, and the alert details, so an
 * alert reads the same wherever it shows: "payments-gateway logs 21.6% errors", "Disk / on web-01 is full in 9 days".
 * Each rule has its own unit: error rate a ratio, latency seconds, disk space a share, disk filling days until full,
 * container restarts a count and container memory a share of the limit, and the database rules sessions, deadlocks,
 * seconds, a failed run, or a share of PostgreSQL's maximum connections or of its transaction ID limit (ADR 0018). A
 * traced job's failed run is the service's alert with the job's name as its part (ADR 0059).
 */

/** The built-in rules in the order every screen lists them. */
export const ruleOrder: AlertRule[] = [
  "error-rate",
  "latency-p95",
  "n-plus-one",
  "disk-space",
  "disk-filling",
  "container-restarts",
  "container-memory",
  "not-reporting",
  "agent-loss",
  "agent-outdated",
  "uptime-down",
  "certificate-expiry",
  "new-issue",
  "job-failed",
  "db-blocking",
  "db-deadlocks",
  "db-long-query",
  "db-backup-age",
  "db-agent-job",
  "db-connections",
  "db-wraparound",
  ...catalogRuleIds,
];

/**
 * A database server the way people say it: its display name when it has one (ADR 0072).
 *
 * @param block - The server's block name, its engine and server, such as `microsoft.sql_server sql-prod-01`.
 * @returns For example `SQL Server sql-prod-01`.
 */
export function serverName(block: string): string {
  const shown = displayNameOf("database", block);

  if (shown !== null) {
    return shown;
  }

  const [engine = "", ...server] = block.split(" ");

  return [engineName(engine), ...server].join(" ");
}

/**
 * The path of a database server's screen.
 *
 * @param block - The server's block name, its engine and server, such as `microsoft.sql_server sql-prod-01`.
 * @returns For example `/databases/microsoft.sql_server/sql-prod-01`.
 */
export function databasePath(block: string): string {
  const [engine = "", ...server] = block.split(" ");

  return `/databases/${encodeURIComponent(engine)}/${encodeURIComponent(server.join(" "))}`;
}

/**
 * A container the way people say it, with the host it runs on, which a container alert keeps as its part (ADR 0018).
 *
 * @param subject - The container's subject: its name, and its host as the part.
 * @returns For example `Container shop-api on web-01`.
 */
export function containerName(subject: Subject): string {
  const shown = subject.part ? displayNameOf("container", `${subject.part}/${subject.name}`) : null;
  const where = subject.part ? ` on ${spokenName("host", subject.part)}` : "";

  return shown !== null ? `${shown}${where}` : `Container ${subject.name}${where}`;
}

/**
 * A service's or a host's name the way people say it: its display name when it has one (ADR 0072), else its name in
 * telemetry. Only for words: paths, links, and commands keep the name in telemetry.
 *
 * @param kind - What the name names.
 * @param name - The name in telemetry.
 * @param host - For a container, the host it runs on, which its display name is filed under with it.
 * @returns For example `Checkout` for `checkout-web`.
 */
export function spokenName(kind: string, name: string, host?: string | null): string {
  if (kind === "container") {
    return (host ? displayNameOf("container", `${host}/${name}`) : null) ?? name;
  }

  return (takesDisplayName(kind) ? displayNameOf(kind, name) : null) ?? name;
}

/**
 * Where a container shows: its own page, named with its host (ADR 0058).
 *
 * @param subject - The container's subject: its name, and its host as the part.
 * @returns For example `/containers/web-01/shop-api`; the Containers list, found by name, when the host is unknown.
 */
export function containerPath(subject: Subject): string {
  return subject.part
    ? `/containers/${encodeURIComponent(subject.part)}/${encodeURIComponent(subject.name)}`
    : `/containers?search=${encodeURIComponent(subject.name)}`;
}

/**
 * The ID of a container's row on its host's screen, for links to it.
 *
 * @param name - The container name.
 * @returns For example `container-shop-api`.
 */
export function containerAnchor(name: string): string {
  return `container-${name.replace(/[^A-Za-z0-9_-]/g, "-")}`;
}

/**
 * An engine the way people say it.
 *
 * @param engine - As `db.system.name` spells it, such as `microsoft.sql_server`.
 * @returns For example `SQL Server` or `PostgreSQL`.
 */
export function engineName(engine: string): string {
  switch (engine) {
    case "microsoft.sql_server":
      return "SQL Server";
    case "postgresql":
      return "PostgreSQL";
    default:
      return engine;
  }
}

/** The days Veyra records for a disk that is not filling, or not within a year. */
export const notFillingDays = 365;

/** What an alert is about, as the home and the alerts endpoints name it. */
export interface Subject {
  /** A service or a host. */
  kind: BlockKind;
  /** The service or host name. */
  name: string;
  /** The part, for example a disk's mount point, or the host a container runs on; null for none. */
  part: string | null;
}

/**
 * The name of a rule.
 *
 * @param rule - The rule.
 * @returns For example `Error rate` or `Disk filling`.
 */
export function ruleName(rule: AlertRule): string {
  if (isLogRule(rule)) {
    return logRuleName(rule);
  }

  if (isCatalogRule(rule)) {
    return catalogName(rule);
  }

  switch (rule) {
    case "error-rate":
      return "Error rate";
    case "latency-p95":
      return "Latency";
    case "disk-space":
      return "Disk space";
    case "disk-filling":
      return "Disk filling";
    case "container-restarts":
      return "Container restarts";
    case "container-memory":
      return "Container memory";
    case "db-blocking":
      return "Blocking";
    case "db-deadlocks":
      return "Deadlocks";
    case "db-long-query":
      return "Long query";
    case "db-backup-age":
      return "Backup age";
    case "db-agent-job":
      return "SQL Agent job";
    case "agent-loss":
      return "Agent losing telemetry";
    case "agent-outdated":
      return "Agent outdated";
    case "not-reporting":
      return "Not reporting";
    case "uptime-down":
      return "Uptime check down";
    case "certificate-expiry":
      return "Certificate expiry";
    case "n-plus-one":
      return "N+1 queries";
    case "new-issue":
      return "New or regressed issue";
    case "job-failed":
      return "Failed job";
    case "db-connections":
      return "Connections";
    case "db-wraparound":
      return "Wraparound";
  }
}

/**
 * Days until a disk is full, the way people say it.
 *
 * @param days - The days; 365 or more means it is not filling.
 * @returns For example `9 days`, `1 day`, `less than a day`, or `not filling`.
 */
export function formatDays(days: number): string {
  if (days >= notFillingDays) {
    return "not filling";
  }

  if (days < 0.5) {
    return "less than a day";
  }

  const whole = Math.round(days);

  return whole === 1 ? "1 day" : `${whole} days`;
}

/**
 * The share of a disk in use, in whole percent; one decimal above 99 % so a full disk does not read 100 % too early.
 *
 * @param ratio - From 0 to 1.
 * @returns For example `86%` or `99.6%`.
 */
export function formatDiskShare(ratio: number): string {
  const percent = ratio * 100;

  return `${percent > 99 && percent < 100 ? Number(percent.toFixed(1)) : Math.round(percent)}%`;
}

/**
 * A measurement in its rule's unit.
 *
 * @param rule - The rule.
 * @param value - The measurement.
 * @returns For example `6.2%`, `420 ms`, `91%`, or `9 days`.
 */
export function formatMeasure(rule: AlertRule, value: number): string {
  if (isLogRule(rule)) {
    return formatLines(value);
  }

  if (isCatalogRule(rule)) {
    return catalogValue(rule, value);
  }

  switch (rule) {
    case "latency-p95":
      return formatSeconds(value);
    case "disk-space":
      return formatDiskShare(value);
    case "disk-filling":
      return formatDays(value);
    case "error-rate":
      return formatRatio(value);
    case "container-restarts":
      return count(value, "restart");
    case "container-memory":
      return formatDiskShare(value);
    case "db-blocking":
      return count(value, "session");
    case "db-deadlocks":
      return count(value, "deadlock");
    case "db-long-query":
    case "db-backup-age":
      return formatSpan(value);
    case "db-agent-job":
    case "job-failed":
      return value >= 1 ? "failed" : "succeeded";
    case "agent-loss":
      return count(value, "time");
    case "agent-outdated":
      return `${count(value, "release")} behind`;
    case "not-reporting":
      return count(value, "minute");
    case "uptime-down":
      return downFor(value);
    case "certificate-expiry":
      return value < 0 ? "expired" : formatDays(value);
    case "n-plus-one":
      return `${count(value, "call")} in one request`;
    case "new-issue":
      return value >= 2 ? "came back" : "new";
    case "db-connections":
    case "db-wraparound":
      return formatDiskShare(value);
  }
}

/**
 * The name of what an alert is about, short enough for a row.
 *
 * @param subject - The subject.
 * @returns For example `payments-gateway`, `web-01 · /var/log`, or `SQL Server sql-prod-01 · shop`.
 */
export function subjectLabel(subject: Subject): string {
  const name = subject.kind === "database" ? serverName(subject.name) : spokenName(subject.kind, subject.name);

  return subject.part ? `${name} · ${subject.part}` : name;
}

// "1 session", "3 sessions".
function count(value: number, noun: string): string {
  const whole = Math.round(value);

  return whole === 1 ? `1 ${noun}` : `${whole} ${noun}s`;
}

/**
 * The title of an alert: what is wrong now, or, once resolved, what was wrong at its worst.
 *
 * @param rule - The rule.
 * @param subject - What it is about.
 * @param value - The measurement to name: the latest while open, the peak once resolved.
 * @param resolved - Whether the alert resolved.
 * @returns For example `Disk / on web-01 is full in 9 days` or `checkout-web answered slowly: p95 3.4 s`.
 */
export function alertTitle(rule: AlertRule, named: Subject, value: number, resolved: boolean): string {
  // A container is named by containerName, with its host; everything else by its display name, if it has one.
  const subject = named.kind === "container" ? named : { ...named, name: spokenName(named.kind, named.name) };
  const disk = `Disk ${subject.part ?? ""} on ${subject.name}`;
  const server = serverName(named.name);

  if (isLogRule(rule)) {
    return logRuleTitle(rule, value, resolved);
  }

  if (isCatalogRule(rule)) {
    return catalogTitle(rule, named, server, value, resolved);
  }

  switch (rule) {
    case "latency-p95":
      return `${subject.name} ${resolved ? "answered" : "answers"} slowly: p95 ${formatSeconds(value)}`;
    case "disk-space":
      return `${disk} ${resolved ? "was" : "is"} ${formatDiskShare(value)} full`;
    case "disk-filling":
      return resolved ? `${disk} was filling: full in ${formatDays(value)}` : `${disk} is full in ${formatDays(value)}`;
    case "error-rate":
      return `${subject.name} ${resolved ? "logged" : "logs"} ${formatRatio(value)} errors`;
    case "container-restarts":
      return `${containerName(named)} restarted ${count(value, "time")} in 15 minutes`;
    case "container-memory":
      return `${containerName(named)} ${resolved ? "used" : "uses"} ${formatDiskShare(value)} of its memory limit`;
    case "db-blocking":
      return `${server}: ${count(value, "session")} ${resolved ? "were" : "are"} blocked`;
    case "db-deadlocks":
      return `${server}: ${count(value, "deadlock")} in 15 min`;
    case "db-long-query":
      return `${server}: a query in ${subject.part ?? "a database"} ${resolved ? "ran" : "has run"} for ${formatSpan(value)}`;
    case "db-backup-age":
      return `${server}: ${subject.part ?? "a database"} ${resolved ? "had" : "has"} no full backup for ${formatSpan(value)}`;
    case "agent-loss":
      return `The Veyra agent on ${subject.name} ${resolved ? "was" : "is"} losing telemetry`;
    case "agent-outdated":
      return `The Veyra agent on ${subject.name} ${resolved ? "was" : "is"} outdated`;
    case "not-reporting": {
      const who = subject.kind === "database" ? server : subject.name;

      return resolved ? `${who} was silent for ${count(value, "minute")}` : `${who} stopped reporting`;
    }
    case "uptime-down":
      return resolved
        ? `${subject.name} was down for ${downFor(value)}`
        : value >= 60
          ? `${subject.name} is down, for ${downFor(value)}`
          : `${subject.name} is down`;
    case "certificate-expiry":
      return value < 0
        ? `The certificate of ${subject.name} ${resolved ? "had" : "has"} expired`
        : `The certificate of ${subject.name} ${resolved ? "was to expire" : "expires"} in ${formatDays(value)}`;
    case "n-plus-one":
      return `${subject.name} ${resolved ? "ran" : "runs"} one query ${count(value, "time")} in a request: ${subject.part ?? ""}`;
    case "new-issue":
      return value >= 2
        ? `${subject.name}: issue ${subject.part ?? ""} came back after it was resolved`
        : `${subject.name}: a new issue, ${subject.part ?? ""}`;
    case "db-agent-job":
      return `${server}: SQL Agent job ${subject.part ?? ""} ${resolved ? "had failed" : "failed"}`;
    case "job-failed":
      return `${subject.name}: job ${subject.part ?? ""} ${resolved ? "had failed" : "failed"}`;
    case "db-connections":
      return `${server}: connections ${resolved ? "were at" : "at"} ${formatDiskShare(value)} of the maximum`;
    case "db-wraparound":
      return `${server}: ${subject.part ?? "a database"} ${resolved ? "was" : "is"} at ${formatDiskShare(value)} of transaction ID wraparound`;
  }
}

/**
 * The title of an open alert on its own server's screen, without the server's name, which the screen already says.
 *
 * @param alert - The open alert.
 * @returns For example `shop has no full backup for 1 d 7 h` on the screen of sql-prod-01.
 */
export function titleOnScreen(alert: Pick<AlertListItem, "rule" | "block" | "value">): string {
  const title = alertTitle(alert.rule, alert.block, alert.value, false);
  const server = `${serverName(alert.block.name)}: `;

  return title.startsWith(server) ? title.slice(server.length) : title;
}

/**
 * The rule as one short line, for a row under the alert's name.
 *
 * @param rule - The rule.
 * @param threshold - The threshold of the alert's severity.
 * @param windowSeconds - The rule's window.
 * @returns For example `Error rate · above 5% for 5 min` or `Disk filling · full within 14 days`.
 */
export function ruleSummary(rule: AlertRule, threshold: number, windowSeconds: number): string {
  if (isLogRule(rule)) {
    return logRuleSummary(rule, threshold);
  }

  if (isCatalogRule(rule)) {
    return catalogSummary(rule, threshold);
  }

  const minutes = Math.round(windowSeconds / 60);

  switch (rule) {
    case "latency-p95":
      return `Latency · p95 above ${formatSeconds(threshold)} for ${minutes} min`;
    case "disk-space":
      return `Disk space · above ${formatDiskShare(threshold)} in use`;
    case "disk-filling":
      return `Disk filling · full within ${formatDays(threshold)}`;
    case "error-rate":
      return `Error rate · above ${formatRatio(threshold)} for ${minutes} min`;
    case "container-restarts":
      return `Container restarts · ${count(threshold, "restart")} or more in ${minutes} min`;
    case "container-memory":
      return `Container memory · above ${formatDiskShare(threshold)} of its limit`;
    case "db-blocking":
      return `Blocking · ${count(threshold, "session")} or more for ${minutes} min`;
    case "db-deadlocks":
      return `Deadlocks · ${count(threshold, "deadlock")} or more in ${minutes} min`;
    case "db-long-query":
      return `Long query · running for ${formatSpan(threshold)} or more`;
    case "db-backup-age":
      return `Backup age · no full backup for ${formatSpan(threshold)}`;
    case "db-agent-job":
      return "SQL Agent job · the last run failed";
    case "agent-loss":
      return `Agent losing telemetry · refused or dropped in ${minutes} min`;
    case "agent-outdated":
      return "Agent outdated · installed with an older Veyra";
    case "not-reporting":
      return `Not reporting · no figures for ${minutes} min`;
    case "uptime-down":
      return "Uptime check down · failed as often in a row as it allows";
    case "certificate-expiry":
      return `Certificate expiry · expires within ${formatDays(threshold)}`;
    case "n-plus-one":
      return `N+1 queries · one statement ${count(threshold, "time")} or more in a request`;
    case "new-issue":
      return "New or regressed issue · first seen, or back, in the last day";
    case "job-failed":
      return "Failed job · the latest finished run failed";
    case "db-connections":
      return `Connections · above ${formatDiskShare(threshold)} of the maximum`;
    case "db-wraparound":
      return `Wraparound · transaction ID age above ${formatDiskShare(threshold)} of the limit`;
  }
}

/**
 * The rule behind an alert in one sentence.
 *
 * @param rule - The rule.
 * @param severity - The alert's severity.
 * @param threshold - The threshold of that severity.
 * @param windowSeconds - The rule's window.
 * @returns The sentence.
 */
export function ruleSentence(
  rule: AlertRule,
  severity: AlertSeverity,
  threshold: number,
  windowSeconds: number,
): string {
  if (isLogRule(rule)) {
    return logRuleSentence(rule, severity, threshold);
  }

  if (isCatalogRule(rule)) {
    return catalogSentence(rule, severity, threshold);
  }

  const word = severityWord(severity);
  const minutes = Math.round(windowSeconds / 60);

  switch (rule) {
    case "latency-p95":
      return `Built-in rule: ${word} when the p95 of requests is ${formatSeconds(threshold)} or more over ${minutes} minutes.`;
    case "disk-space":
      return `Built-in rule: ${word} when ${formatDiskShare(threshold)} or more of a disk is in use.`;
    case "disk-filling":
      return `Built-in rule: ${word} when a disk is full within ${formatDays(threshold)} at the pace of the last day.`;
    case "error-rate":
      return `Built-in rule: ${word} when ${formatRatio(threshold)} or more of records are errors over ${minutes} minutes.`;
    case "container-restarts":
      return `Built-in rule: ${word} at ${count(threshold, "restart")} or more in ${minutes} minutes. It clears after ${minutes} minutes without one.`;
    case "container-memory":
      return `Built-in rule: ${word} when a container uses ${formatDiskShare(threshold)} or more of its memory limit.`;
    case "db-blocking":
      return `Built-in rule: ${word} when ${count(threshold, "session")} or more stay blocked for ${minutes} minutes. It clears after 5 minutes without one.`;
    case "db-deadlocks":
      return `Built-in rule: ${word} at ${count(threshold, "deadlock")} or more in ${minutes} minutes. It clears after 30 minutes without one.`;
    case "db-long-query":
      return `Built-in rule: ${word} when a query has run for ${formatSpan(threshold)} or more. It clears once none has for 5 minutes.`;
    case "db-backup-age":
      return `Built-in rule: ${word} when a database has had no full backup for ${formatSpan(threshold)}. A new backup clears it.`;
    case "db-agent-job":
      return `Built-in rule: ${word} when the last run of a SQL Agent job failed. The next successful run clears it.`;
    case "agent-loss":
      return `Built-in rule: ${word} when a Veyra agent refuses or drops telemetry. It clears after ${minutes} minutes without a loss.`;
    case "agent-outdated":
      return `Built-in rule: ${word} when a Veyra agent runs an older release than this Veyra installs. It clears once the agent is updated.`;
    case "not-reporting":
      return (
        `Built-in rule: critical when a database server or host sends no figures for ${minutes} minutes, a warning ` +
        "when the server answers but refuses Veyra's agent. It clears once figures arrive again; until then, its " +
        "other alerts stay open."
      );
    case "uptime-down":
      return "Built-in rule: critical when an uptime check fails as many times in a row as it allows, or its Windows service stops. It clears at the check's first success, and the notification says how long it was down.";
    case "certificate-expiry":
      return `Built-in rule: ${word} when the certificate of an HTTPS uptime check expires within ${formatDays(threshold)}. It clears once the certificate is renewed.`;
    case "n-plus-one":
      return `Built-in rule, off at first: advice when one request of a route runs the same database statement ${count(threshold, "time")} or more. It reads the newest traces every 5 minutes and clears when the repeats are gone.`;
    case "new-issue":
      return "Built-in rule: a warning for an issue first seen in the last day, or one that came back after it was resolved. It clears when the issue is resolved or ignored, or after the day.";
    case "job-failed":
      return `Built-in rule: ${word} when the latest finished run of a traced job failed. A later run that succeeds clears it.`;
    case "db-connections":
      return `Built-in rule: ${word} when ${formatDiskShare(threshold)} or more of the server's maximum connections are in use.`;
    case "db-wraparound":
      return (
        `Built-in rule: ${word} when a database's oldest transaction ID is ${formatDiskShare(threshold)} or more ` +
        "of the way to wraparound. A vacuum that freezes old rows clears it."
      );
  }
}

/**
 * What a rule measures, before its thresholds, for the list of built-in rules.
 *
 * @param rule - The rule.
 * @param windowSeconds - Its window.
 * @returns What it measures, before the thresholds.
 */
export function ruleMeasures(rule: AlertRule, windowSeconds: number): string {
  if (isLogRule(rule)) {
    return logRuleMeasures(rule);
  }

  if (isCatalogRule(rule)) {
    return catalogMeasures(rule);
  }

  const minutes = Math.round(windowSeconds / 60);

  switch (rule) {
    case "latency-p95":
      return `p95 of a service's requests over ${minutes} minutes`;
    case "disk-space":
      return "Share of a disk in use";
    case "disk-filling":
      return "Full at the pace of the last day";
    case "error-rate":
      return `Of a service's log records over ${minutes} minutes`;
    case "container-restarts":
      return `Restarts of a container in ${minutes} minutes`;
    case "container-memory":
      return "Memory a container uses of its limit";
    case "db-blocking":
      return `Sessions of a database server blocked for ${minutes} minutes`;
    case "db-deadlocks":
      return `Deadlocks on a database server in ${minutes} minutes`;
    case "db-long-query":
      return "The longest running query of a database";
    case "db-backup-age":
      return "Time since a database's last full backup";
    case "db-agent-job":
      return "The last run of a SQL Agent job";
    case "agent-loss":
      return `Times a Veyra agent refused or dropped telemetry in ${minutes} minutes`;
    case "agent-outdated":
      return "Releases a Veyra agent is behind the one this Veyra installs";
    case "not-reporting":
      return "Minutes a database server or host has sent no figures";
    case "uptime-down":
      return "How long an uptime check has been down";
    case "certificate-expiry":
      return "Days before an HTTPS check's certificate expires";
    case "n-plus-one":
      return "The most calls of one database statement in one request of a route";
    case "new-issue":
      return "Whether an issue is new, or came back after it was resolved";
    case "job-failed":
      return "The latest finished run of a traced job";
    case "db-connections":
      return "Connections in use of a server's maximum (PostgreSQL)";
    case "db-wraparound":
      return "Transaction ID age of a database, of the wraparound limit (PostgreSQL)";
  }
}

/**
 * A threshold as the list of built-in rules writes it.
 *
 * @param rule - The rule.
 * @param threshold - The threshold.
 * @returns For example `1%`, `1 s`, `90%`, or `within 14 days`.
 */
export function formatThreshold(rule: AlertRule, threshold: number): string {
  if (isLogRule(rule)) {
    // A rule on a log query alerts above or below its count (ADR 0060); bare lines until the rules have answered.
    const found = findLogRule(rule);

    return found ? `${comparisonWords(found)} ${formatLines(threshold)}` : formatLines(threshold);
  }

  if (rule === "uptime-down") {
    return "when down";
  }

  return rule === "disk-filling" || rule === "certificate-expiry"
    ? `within ${formatDays(threshold)}`
    : formatMeasure(rule, threshold);
}

/**
 * How long a check has been down, in its largest units.
 *
 * @param seconds - The seconds.
 * @returns For example `45 s`, `12 min`, `2 h 5 min`, or `3 d 4 h`.
 */
export function downFor(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));

  if (whole < 60) {
    return `${whole} s`;
  }

  const minutes = Math.round(whole / 60);

  if (minutes < 60) {
    return `${minutes} min`;
  }

  const hours = Math.floor(minutes / 60);

  if (hours < 24) {
    return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
  }

  const days = Math.floor(hours / 24);

  return hours % 24 === 0 ? `${days} d` : `${days} d ${hours % 24} h`;
}

/**
 * Who changes a rule's levels and where: Admins on the Settings screen for a built-in rule, Editors on its own page
 * for a rule on a log query (ADR 0060).
 *
 * @param rule - The rule.
 * @returns A sentence, for example `Editors change it on its page.`
 */
export function whoChangesIt(rule: AlertRule): string {
  return isLogRule(rule) ? "Editors change it on its page." : "Admins change the levels on the Settings screen.";
}
