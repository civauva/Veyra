import type { AssistantEntry, PageReading } from "../assistant/entry";
import type { UptimeCheckList } from "../api/types";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/guides/uptime-checks.md";

/**
 * How the uptime checks stand now, from their counts by state: down checks first.
 *
 * @param list - The checks and their counts by state, whatever the list asked for.
 * @returns The line, and the list to start at when a check is down.
 */
export function readUptime({ up, down, waiting, paused }: UptimeCheckList): PageReading {
  if (down > 0) {
    return {
      verdict: {
        headline: down === 1 ? "One check down." : `${down} checks down.`,
        text: "Down checks lead the list; each opens what it found and how to fix it.",
        tone: "bad",
      },
      start: "list",
    };
  }

  if (up + waiting + paused === 0) {
    return {
      verdict: { headline: "No check yet.", text: "Editors add one with Add a check.", tone: "none" },
    };
  }

  const rest = [waiting > 0 ? `${waiting} waiting` : null, paused > 0 ? `${paused} paused` : null].filter(Boolean);

  return {
    verdict: {
      headline: "Nothing down.",
      text: `${up} up${rest.length > 0 ? `, ${rest.join(", ")}` : ""}.`,
      tone: "ok",
    },
  };
}

/** The Assistant's entry for the uptime checks (ADR 0071): tests Veyra runs from outside, down first. */
export const uptimeAssistant: AssistantEntry<UptimeCheckList> = {
  route: "uptime",
  name: "Uptime checks",
  purpose: "The tests Veyra runs from outside against sites, ports, names, hosts, and Windows services, down first.",
  parts: [
    {
      id: "state",
      icon: "state",
      title: "What it is",
      says: "What the checks test and what a down check does. Editors add a check here.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Checks by state",
      says: "How many are down, up, waiting, and paused. A count sets the list to that state; again clears it.",
    },
    {
      id: "filters",
      icon: "filter",
      title: "Find and filter",
      says: "In the Checks card, under its title: a search by name or target, and the state. The server filters.",
    },
    {
      id: "list",
      icon: "table",
      title: "The checks",
      says: "Down first, each with since when, its uptime over the range, and its last response. A row opens the check.",
    },
  ],
  read: readUptime,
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
