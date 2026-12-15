import type { AssistantEntry, PageReading } from "../../../assistant/entry";
import type { IncidentItem } from "../../../api/types";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/architecture/alerting.md#incidents";

/**
 * How the Incidents screen stands now, from the incidents it lists: the open ones by their worst level, and whether
 * someone took them. An acknowledged incident still needs care, but someone works on it.
 *
 * @param items - The incidents of the last 30 days, every state.
 * @returns The line, and the list to start at when an incident is open and nobody took it.
 */
export function readIncidents(items: IncidentItem[]): PageReading {
  const open = items.filter((one) => one.state !== "resolved");
  const untaken = open.filter((one) => one.state === "open");
  const criticals = untaken.filter((one) => one.severity === "Critical").length;

  if (criticals > 0) {
    return {
      verdict: {
        headline: criticals === 1 ? "One critical incident open." : `${criticals} critical incidents open.`,
        text: `Nobody has acknowledged ${criticals === 1 ? "it" : "them"} yet; an incident opens what spreads where and what ends it.`,
        tone: "bad",
      },
      start: "list",
    };
  }

  if (untaken.length > 0) {
    return {
      verdict: {
        headline: untaken.length === 1 ? "One incident open." : `${untaken.length} incidents open.`,
        text: `Nothing critical, and nobody has acknowledged ${untaken.length === 1 ? "it" : "them"} yet.`,
        tone: "warn",
      },
      start: "list",
    };
  }

  if (open.length > 0) {
    return {
      verdict: {
        headline: open.length === 1 ? "One incident acknowledged." : `${open.length} incidents acknowledged.`,
        text: "Someone works on every open incident.",
        tone: "warn",
      },
    };
  }

  return {
    verdict: {
      headline: "No incident open.",
      text: `${items.length} in the last 30 days, all resolved.`,
      tone: "ok",
    },
  };
}

/**
 * The Assistant's entry for the Incidents screen (ADR 0071): related alerts grouped into one thing to work on, the
 * open ones first.
 */
export const incidentsAssistant: AssistantEntry<IncidentItem[]> = {
  route: "incidents",
  name: "Incidents",
  purpose: "Related alerts grouped into one thing to work on: what is open now, and what happened in the last 30 days.",
  parts: [
    {
      id: "state",
      icon: "state",
      title: "Open now",
      says: "The pill beside the title counts the open incidents, red when one is critical.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Figures",
      says: "Open, acknowledged, and the alerts in them; Advanced adds the last 30 days and the time to resolve. Most set the list to what they count.",
    },
    {
      id: "states",
      icon: "filter",
      title: "State",
      says: "Open, acknowledged, resolved, or all. The server filters the list.",
    },
    {
      id: "list",
      icon: "table",
      title: "The incidents",
      says: "Open ones first, the newest after, with severity, what they hit, and their state. A title opens the incident.",
    },
  ],
  read: readIncidents,
  more: {
    flow: ["An alert opens", "It joins an incident on a related block within 15 minutes", "Resolved when quiet"],
    terms: [
      { term: "Incident", meaning: "Alerts on related blocks, opened within minutes of each other." },
      { term: "Acknowledged", meaning: "Someone said they work on it; reminders stop." },
      { term: "Quiet", meaning: "No alert open any more; it resolves after a few minutes unless one opens again." },
    ],
    guide,
  },
};
