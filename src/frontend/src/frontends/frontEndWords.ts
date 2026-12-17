import type { FrontEnd } from "../api/types";

/** Whether a front end has sent: waiting for its first page, receiving, or with a page refused since (ADR 0087). */
export type FrontEndState = "waiting" | "receiving" | "refused";

/** Each state's words. */
export const frontEndStateLabels: Record<FrontEndState, string> = {
  waiting: "Waiting for its first page",
  receiving: "Receiving",
  refused: "Pages refused",
};

/** Each state's tone, for its pill. */
export const frontEndStateTones: Record<FrontEndState, "ok" | "wait" | "bad"> = {
  waiting: "wait",
  receiving: "ok",
  refused: "bad",
};

/**
 * The service name Veyra suggests for what people call a front end: lower case, words joined by dashes, nothing else.
 * An Admin may change it under More options.
 *
 * @param name - What people call the front end, such as `VP@Malac`.
 * @returns The service name, such as `vp-malac`; empty when the name has no letter or digit.
 */
export function serviceFrom(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

/**
 * Where a front end stands, from when its pages were last taken and last refused.
 *
 * @param frontEnd - The front end.
 * @returns Waiting until its first page, refused when a page was refused after the last one taken, else receiving.
 */
export function frontEndState(frontEnd: FrontEnd): FrontEndState {
  const { takenAt, refusedAt } = frontEnd.seen;

  if (refusedAt && (!takenAt || Date.parse(refusedAt) > Date.parse(takenAt))) {
    return "refused";
  }

  return takenAt ? "receiving" : "waiting";
}

/**
 * Where a front end runs, in words: its websites' names, and a developer's machine when it allows one.
 *
 * @param frontEnd - The front end.
 * @returns For example `shop.example.com and on a developer's machine`.
 */
export function whereWords(frontEnd: Pick<FrontEnd, "origins" | "allowLocalDevelopment">): string {
  const sites = frontEnd.origins.map(hostOf).join(", ");

  if (!frontEnd.allowLocalDevelopment) {
    return sites;
  }

  return sites ? `${sites} and on a developer's machine` : "On a developer's machine";
}

/**
 * Whether a site is a developer's own machine: any port of localhost, 127.0.0.1, or [::1], as Veyra allows it with
 * local development switched on.
 *
 * @param origin - The site, such as `https://localhost:7080`.
 * @returns True for this machine.
 */
export function isLocalOrigin(origin: string): boolean {
  const url = parse(origin);

  return url !== null && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

/** The one-click fix for a refused page. */
export interface AllowFix {
  /** The button's words. */
  label: string;
  /** True to switch local development on; false to add {@link AllowFix.origin}. */
  local: boolean;
  /** The site to add, as an origin; null for this machine. */
  origin: string | null;
}

/**
 * The fix for a page refused because of its site: allow this machine, or add the site.
 *
 * @param refusedOrigin - The site the refused page came from, as the browser said it.
 * @returns The fix, or null when there is no site to allow.
 */
export function allowFix(refusedOrigin: string | null): AllowFix | null {
  const url = refusedOrigin ? parse(refusedOrigin) : null;

  if (url === null) {
    return null;
  }

  return isLocalOrigin(url.origin)
    ? { label: "Allow this machine", local: true, origin: null }
    : { label: `Allow ${url.host}`, local: false, origin: url.origin };
}

// A site's name with its port, such as shop.example.com; what was written when it is no address.
function hostOf(origin: string): string {
  return parse(origin)?.host ?? origin;
}

function parse(origin: string): URL | null {
  try {
    const url = new URL(origin);

    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}
