import type { CheckKind, CheckState, CheckWatches, UptimeCheck } from "../api/types";

/*
 * Words of the uptime checks (ADR 0049), shared by the list, a check's page, and its editor, so a check reads the same
 * everywhere: "Shop · HTTP(S) · https://shop.example.com", "down for 12 min", "99.95%".
 */

/** Each kind of check, as the screens name it. */
export const kindLabels: Record<CheckKind, string> = {
  http: "HTTP(S)",
  tcp: "TCP port",
  dns: "DNS",
  ping: "Ping",
  "windows-service": "Windows service on a host",
};

/** Each state, as a pill says it. */
export const stateLabels: Record<CheckState, string> = {
  down: "Down",
  waiting: "Waiting",
  up: "Up",
  paused: "Paused",
};

/** The tone a state is drawn in: error, caution, good, or quiet. */
export type CheckTone = "bad" | "wait" | "good" | "quiet";

/** Each state's tone. */
export const stateTones: Record<CheckState, CheckTone> = {
  down: "bad",
  waiting: "wait",
  up: "good",
  paused: "quiet",
};

/**
 * A check's page.
 *
 * @param id - The check's ID.
 * @returns Its path, such as `/uptime/0195…`.
 */
export function checkPath(id: string): string {
  return `/uptime/${encodeURIComponent(id)}`;
}

/**
 * The page of what a check watches (VEY-150): a service's page in the check's environment, or a host's page.
 *
 * @param watches - The service or host.
 * @param environment - The check's environment, which a service's page is read in.
 * @returns Its path, such as `/metrics/services/shop-web?environment=production` or `/metrics/hosts/win-01`.
 */
export function watchesPath(watches: CheckWatches, environment: string): string {
  return watches.kind === "service"
    ? `/metrics/services/${encodeURIComponent(watches.name)}?${new URLSearchParams({ environment }).toString()}`
    : `/metrics/hosts/${encodeURIComponent(watches.name)}`;
}

/**
 * Reads what a check watches as an address spells it, the way the server's `watches` parameter does.
 *
 * @param value - For example `service:shop-web` or `host:win-01`; null when the address has none.
 * @returns The service or host, or null when the value names neither.
 */
export function parseWatches(value: string | null): CheckWatches | null {
  const colon = value?.indexOf(":") ?? -1;

  if (value === null || colon <= 0) {
    return null;
  }

  const kind = value.slice(0, colon).trim().toLowerCase();
  const name = value.slice(colon + 1).trim();

  return (kind === "service" || kind === "host") && name !== "" ? { kind, name } : null;
}

/**
 * What a check watches, in words that say which kind it is, so a service is never taken for a Windows service.
 *
 * @param watches - The service or host.
 * @returns For example `the service shop-web` or `the host win-01`.
 */
export function watchesWords(watches: CheckWatches): string {
  return `the ${watches.kind} ${watches.name}`;
}

/**
 * What a check checks, in a few words.
 *
 * @param check - The check.
 * @returns For example `https://shop.example.com/health` or `Spooler on win-01`.
 */
export function targetWords(check: Pick<UptimeCheck, "kind" | "target" | "service">): string {
  return check.kind === "windows-service" ? `${check.service ?? "?"} on ${check.target}` : check.target;
}

/**
 * Uptime as a share, with as many decimals as tell 99.9% from 99.99%.
 *
 * @param ratio - The uptime from 0 to 1, or null when unknown.
 * @returns For example `100%`, `99.95%`, `97.3%`, or `—`.
 */
export function uptimeWords(ratio: number | null): string {
  if (ratio === null) {
    return "—";
  }

  const percent = ratio * 100;

  if (percent >= 100) {
    return "100%";
  }

  // Never round up to 100%: a check that was down at all says so.
  const decimals = percent >= 99 ? 2 : 1;
  const factor = 10 ** decimals;

  return `${Number((Math.floor(percent * factor) / factor).toFixed(decimals))}%`;
}

/**
 * A response time.
 *
 * @param ms - The milliseconds, or null when unknown.
 * @returns For example `84 ms`, `1.2 s`, or `—`.
 */
export function msWords(ms: number | null): string {
  if (ms === null) {
    return "—";
  }

  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/**
 * A span of time in its largest units.
 *
 * @param milliseconds - The span.
 * @returns For example `45 s`, `12 min`, `3 h 5 min`, or `2 d 4 h`.
 */
export function spanWords(milliseconds: number): string {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));

  if (seconds < 60) {
    return `${seconds} s`;
  }

  const minutes = Math.floor(seconds / 60);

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
 * Since when a check has been as it is.
 *
 * @param check - The check's state and since when.
 * @param now - The time, in milliseconds since the epoch.
 * @returns For example `down for 12 min`, `up for 3 d 4 h`, or `waiting for its first run`.
 */
export function sinceWords(check: Pick<UptimeCheck, "state" | "since" | "kind">, now: number = Date.now()): string {
  if (check.state === "waiting" || check.since === null) {
    return check.kind === "windows-service"
      ? "waiting for the Windows service's first event"
      : "waiting for its first run";
  }

  const span = spanWords(now - Date.parse(check.since));

  switch (check.state) {
    case "down":
      return `down for ${span}`;
    case "up":
      return `up for ${span}`;
    default:
      return `paused for ${span}`;
  }
}

/**
 * How often a check runs.
 *
 * @param check - The check.
 * @returns For example `every 60 s`, `every 5 min`, or `on every change` for a Windows service.
 */
export function intervalWords(check: Pick<UptimeCheck, "kind" | "intervalSeconds">): string {
  if (check.kind === "windows-service") {
    return "on every change";
  }

  const seconds = check.intervalSeconds;

  return seconds % 60 === 0 && seconds >= 120 ? `every ${seconds / 60} min` : `every ${seconds} s`;
}

/** What a certificate's expiry says, and how worrying it is. */
export interface CertificateWords {
  /** For example `in 42 days`, `in 2 days`, `today`, or `expired`. */
  text: string;
  /** Its tone: good beyond 14 days, caution within, bad within 3 days or once expired. */
  tone: CheckTone;
  /** The whole days left, below 0 once expired. */
  days: number;
}

/**
 * When an HTTPS check's certificate expires, in words the Certificate expiry rule agrees with.
 *
 * @param expiresAt - When it expires, or null when unknown.
 * @param now - The time, in milliseconds since the epoch.
 * @returns The words, or null when there is no certificate.
 */
export function certificateWords(expiresAt: string | null, now: number = Date.now()): CertificateWords | null {
  if (expiresAt === null) {
    return null;
  }

  const left = (Date.parse(expiresAt) - now) / 86_400_000;
  const days = Math.floor(left);
  const tone: CheckTone = left <= 3 ? "bad" : left <= 14 ? "wait" : "good";

  if (left < 0) {
    return { text: "expired", tone, days };
  }

  if (left < 1) {
    return { text: "today", tone, days };
  }

  return { text: days === 1 ? "in 1 day" : `in ${days} days`, tone, days };
}
