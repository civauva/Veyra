import type { AssistantEntry, PageReading } from "../assistant/entry";
import type { UptimeCheckDetail } from "../api/types";
import { certificateWords, kindLabels, msWords, sinceWords, targetWords, uptimeWords } from "./uptimeWords";

/** What a check's screen holds, which its Assistant entry reads (ADR 0071). */
export interface CheckPage {
  /** The check with its figures over the range. */
  details: UptimeCheckDetail;
  /** The time the screen reads it at, in milliseconds since the epoch, so the reading stays pure. */
  now: number;
}

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/guides/uptime-checks.md";

/** A sentence from words such as `down for 12 min`. */
function sentence(words: string): string {
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;
}

/**
 * How a check stands now: down first, then a certificate that expires soon, then its state.
 *
 * @param page - The check and the time it is read at.
 * @returns The line, and the part to start at when something needs the person.
 */
export function readCheck({ details, now }: CheckPage): PageReading {
  const { check } = details;
  const since = sentence(sinceWords(check, now));

  if (check.state === "down") {
    return {
      verdict: {
        headline: "Down.",
        text: `${check.lastDetail ?? "The check failed."} ${since} What needs you says how to fix it.`,
        tone: "bad",
      },
      start: "needs",
    };
  }

  const certificate = certificateWords(check.certificateExpiresAt, now);

  if (certificate && certificate.tone !== "good") {
    return {
      verdict: {
        headline: certificate.text === "expired" ? "Certificate expired." : `Certificate expires ${certificate.text}.`,
        text: "Renew it before visitors are turned away; the certificate rule warns 14 days before.",
        tone: certificate.tone === "bad" ? "bad" : "warn",
      },
      start: "figures",
    };
  }

  if (check.state !== "up") {
    return { verdict: { headline: check.state === "paused" ? "Paused." : "Waiting.", text: since, tone: "none" } };
  }

  return {
    verdict: {
      headline: "Up.",
      text: `${since} Uptime ${uptimeWords(check.uptime)} over the range, last answer in ${msWords(check.lastMs)}.`,
      tone: "ok",
    },
  };
}

/** The Assistant's entry for one uptime check (ADR 0071): is its target up, and since when. */
export const checkAssistant: AssistantEntry<CheckPage> = {
  route: "uptime-check",
  name: "Uptime check",
  purpose: "One check Veyra runs: whether its target is up, since when, and how fast it answers.",
  question: ({ details }) => `Is ${details.check.name} up?`,
  about: ({ details }) => `${kindLabels[details.check.kind]}: ${targetWords(details.check)}.`,
  parts: [
    {
      id: "state",
      icon: "state",
      title: "Its state, and what needs you",
      says: "The pill says whether it is up; the line says since when and what needs you. Editors pause or change it here.",
    },
    {
      id: "areas",
      icon: "list",
      title: "Its areas",
      says: "Now, and in Advanced its Outages and Runs, each lit by its own alerts.",
    },
    {
      id: "needs",
      icon: "alert",
      title: "What needs you",
      says: "Only while it is down: what the last run found, the steps to fix it, and the rule's page.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Figures",
      says: "State, uptime, response, and the certificate when it has one. Advanced shows the last run otherwise; there uptime opens the outages and the last run the runs.",
    },
    {
      id: "response",
      icon: "chart",
      title: "Response time",
      says: "How long the target took to answer over the range. In Advanced a step lists its runs.",
    },
    {
      id: "history",
      icon: "table",
      title: "Outages and runs",
      says: "On Outages, the times it was down; on Runs, each run or Windows service event. Newest first; an outage lists the runs around it.",
      advanced: true,
    },
    {
      id: "settings",
      icon: "settings",
      title: "Settings",
      says: "What the check checks, what counts as up, and who added and changed it.",
      advanced: true,
    },
  ],
  read: readCheck,
  more: {
    flow: [
      "Veyra calls the target, or the agent watches the Windows service",
      "A result per run",
      "Down after failures in a row",
    ],
    terms: [
      { term: "Down", meaning: "The target failed as many times in a row as the check allows. It raises an alert." },
      { term: "Uptime", meaning: "The share of the range the check was not down." },
    ],
    guide,
  },
};
