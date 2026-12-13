import type { AssistantEntry, PageReading } from "../../assistant/entry";
import type { AlertSummary } from "../../api/types";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/architecture/alerting.md";

/**
 * How the Alerts screen stands now, from its summary of the period: the open alerts by level, worst first. Advice is
 * never urgent, so it never tints the line (ADR 0061).
 *
 * @param summary - The counts of the period.
 * @returns The line, and the list to start at when something is open that needs a person.
 */
export function readAlerts(summary: AlertSummary): PageReading {
  const { openCriticals, openWarnings, openAdvice } = summary;
  const advice = openAdvice > 0 ? ` ${openAdvice} advice ${openAdvice === 1 ? "waits" : "wait"} under Advice.` : "";

  if (openCriticals > 0) {
    return {
      verdict: {
        headline: `${openCriticals} critical open.`,
        text: `Act on ${openCriticals === 1 ? "it" : "them"} first; each line opens what it means and how to fix it.`,
        tone: "bad",
      },
      start: "list",
    };
  }

  if (openWarnings > 0) {
    return {
      verdict: {
        headline: openWarnings === 1 ? "One warning open." : `${openWarnings} warnings open.`,
        text: `Nothing critical; ${openWarnings === 1 ? "it needs" : "they need"} care soon.`,
        tone: "warn",
      },
      start: "list",
    };
  }

  return {
    verdict: {
      headline: "Nothing open needs you.",
      text: `No critical or warning alert is open.${advice}`,
      tone: "ok",
    },
  };
}

/**
 * The Assistant's entry for the Alerts screen (ADR 0071): every alert of the period, what is open now, and the rules
 * that raise them.
 */
export const alertsAssistant: AssistantEntry<AlertSummary> = {
  route: "alerts",
  name: "Alerts",
  purpose: "Every alert of the period across what you may see: what is open now, and what opened and closed.",
  parts: [
    {
      id: "state",
      icon: "state",
      title: "Open now",
      says: "The pill beside the title counts the open alerts, red with a critical one; the line under it sums up the period.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Figures of the period",
      says: "Open now, all of the period, resolved, and how long they stayed open. Each sets the list below to the alerts it counts.",
    },
    {
      id: "days",
      icon: "chart",
      title: "Alerts per day",
      says: "How many alerts opened each day, coloured by the worst. A day's bar lists that day's alerts; the chip clears it.",
    },
    {
      id: "filters",
      icon: "filter",
      title: "Filters",
      says: "Open, resolved, or all, and the level. Advanced adds the rule and a search by service, host, or disk.",
    },
    {
      id: "list",
      icon: "table",
      title: "The alerts",
      says: "Newest first. The level opens what it means and how to fix it; the name opens the alert, its thing opens the thing's page.",
    },
    {
      id: "rules",
      icon: "alert",
      title: "Built-in rules",
      says: "Each rule as a card with its levels as a bar from fine to critical. Rules with alerts open now come first, in the colour of the worst; then the busiest; a rule with none in the period fades. A card opens the rule.",
      advanced: true,
    },
    {
      id: "log-rules",
      icon: "text",
      title: "Log rules",
      says: "Rules over log lines, as they arrive. Editors add and change them here.",
      advanced: true,
    },
  ],
  read: readAlerts,
  more: {
    flow: ["Veyra's rules, every minute", "An alert when a measure crosses a level", "Resolved when it is back"],
    terms: [
      { term: "Critical", meaning: "Act now. Channels are told at once." },
      { term: "Warning", meaning: "Needs care soon; nobody is harmed if it waits a day." },
      { term: "Advice", meaning: "A recommendation. Never sent, never urgent." },
    ],
    guide,
  },
};
