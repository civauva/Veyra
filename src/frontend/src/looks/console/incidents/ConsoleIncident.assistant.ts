import type { AssistantEntry, PageReading } from "../../../assistant/entry";
import type { IncidentDetails } from "../../../api/types";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/architecture/alerting.md#incidents";

/**
 * How an incident stands now: resolved, quiet while it waits to resolve, taken by someone, or open with nobody on it.
 * Only an incident nobody took asks the person to start at Now.
 *
 * @param details - The incident with its alerts and figures.
 * @returns The line, and Now to start at when the incident is open and nobody acknowledged it.
 */
export function readIncident({ incident }: IncidentDetails): PageReading {
  if (incident.state === "resolved") {
    return {
      verdict: {
        headline: "Resolved.",
        text: "Every alert of it resolved; Advanced's Timeline tells what happened.",
        tone: "ok",
      },
    };
  }

  if (incident.quietSince !== null) {
    return {
      verdict: {
        headline: "Quiet.",
        text: "No alert of it is open; it resolves in a few minutes unless a related alert opens.",
        tone: "ok",
      },
    };
  }

  if (incident.state === "acknowledged") {
    return {
      verdict: {
        headline: `Acknowledged by ${incident.acknowledgedBy ?? "someone"}.`,
        text: "Someone works on it; Now says what spreads where and what ends it.",
        tone: incident.severity === "Critical" ? "bad" : "warn",
      },
    };
  }

  return {
    verdict: {
      headline: incident.severity === "Critical" ? "Critical, and nobody on it." : "A warning, and nobody on it.",
      text: "Now says what spreads where and what ends it; Acknowledge tells the channels you took it.",
      tone: incident.severity === "Critical" ? "bad" : "warn",
    },
    start: "now",
  };
}

/**
 * The Assistant's entry for an incident (ADR 0071): its row, its strip of Now, its things, and Timeline, and the part
 * the strip opens below.
 */
export const incidentAssistant: AssistantEntry<IncidentDetails> = {
  route: "incident",
  name: "Incident",
  purpose: "One incident: what spreads where, what ends it, and who works on it.",
  question: ({ incident }) => `What spreads where in ${incident.key}, and what ends it?`,
  parts: [
    {
      id: "row",
      icon: "state",
      title: "The incident",
      says: "Its title, how long it is open, its effect, and who acknowledged it. Editors acknowledge it here; the runbook or How to fix it opens the fix.",
    },
    {
      id: "strip",
      icon: "list",
      title: "Now, its things, Timeline",
      says: "Now, then the things in it with the likely cause first, and in Advanced Timeline. Each opens below the strip.",
    },
    {
      id: "now",
      icon: "chart",
      title: "Now",
      says: "One sentence on what spreads where, the things together in one chart, and how it spreads.",
    },
    {
      id: "fix",
      icon: "action",
      title: "How to fix it",
      says: "What the alert of the likely cause means and the first steps to fix it, from its rule. Its alert says more.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Figures",
      says: "First detected, the leading measure, what it hits, its alerts, how long, and who was told. The measure opens its alert; alerts and told open Timeline.",
      advanced: true,
    },
    {
      id: "checks",
      icon: "alert",
      title: "Path and what to check",
      says: "The execution path that failed with its exception, the possible causes from the rules, and the components it touches.",
      advanced: true,
    },
    {
      id: "logs",
      icon: "text",
      title: "Correlated logs",
      says: "Warnings and errors of the affected blocks around the incident. Show all opens them in Explore.",
      advanced: true,
    },
    {
      id: "opened",
      icon: "link",
      title: "Opened from the strip",
      says: "A thing shows the area its alert is about, as its own page draws it; its page is one click further. In Advanced, Timeline tells what happened, in order.",
    },
  ],
  read: readIncident,
  more: {
    flow: ["Alerts on related blocks", "Grouped into one incident", "Acknowledged, quiet, then resolved"],
    terms: [
      { term: "Likely cause", meaning: "The thing the most others in it depend on, or the first to alert." },
      { term: "Acknowledge", meaning: "Say you work on it: the channels hear who took it, and reminders stop." },
      { term: "Quiet", meaning: "No alert open any more; it resolves after a few minutes unless one opens again." },
    ],
    guide,
  },
};
