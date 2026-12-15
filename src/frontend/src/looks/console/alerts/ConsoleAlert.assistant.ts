import type { AssistantEntry, PageReading } from "../../../assistant/entry";
import { headline } from "../../../alerts/alertFormat";
import { ruleName, subjectLabel } from "../../../alerts/ruleWords";
import type { AlertDetails } from "../../../api/types";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/architecture/alerting.md#alert-details";

/**
 * How an alert stands now: resolved, open at Critical or Warning, or Advice, which is never urgent and never tints the
 * line (ADR 0061). An open critical or warning starts at how to fix it.
 *
 * @param alert - The alert.
 * @returns The line, and the fix to start at while it is open at Warning or worse.
 */
export function readAlert(alert: AlertDetails): PageReading {
  const said = `${headline(alert)}.`;

  if (alert.resolvedAt !== null) {
    return { verdict: { headline: "Resolved.", text: said, tone: "ok" } };
  }

  if (alert.severity === "Advice") {
    return { verdict: { headline: "Advice.", text: `${said} A recommendation; nothing is urgent.`, tone: "none" } };
  }

  const critical = alert.severity === "Critical";

  return {
    verdict: {
      headline: critical ? "Critical, open now." : "A warning, open now.",
      text: `${said} How to fix lists the steps; it resolves once the measure is back.`,
      tone: critical ? "bad" : "warn",
    },
    start: "fix",
  };
}

/**
 * The Assistant's entry for an alert (ADR 0071): its head with the ways onward, its figures and chart, what it means and
 * how to fix it, and in Advanced the logs around it, its timeline, its rule, and the blocks it touches.
 */
export const alertAssistant: AssistantEntry<AlertDetails> = {
  route: "alert",
  name: "Alert",
  purpose: "One alert: what crossed which level where, what it means, and how to fix it.",
  question: (alert) => `Why does ${ruleName(alert.rule).toLowerCase()} alert on ${subjectLabel(alert.block)}?`,
  parts: [
    {
      id: "head",
      icon: "state",
      title: "The alert",
      says: "What happened where, and its level. Its buttons ignore it, open its thing's page, and in Advanced its incident and its rule.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Figures",
      says: "The measure now against its threshold, its worst, and how long it is open.",
    },
    {
      id: "chart",
      icon: "chart",
      title: "Chart",
      says: "The measure around the alert in one sentence and a chart: now against the levels and how long it was above them; the levels tint the plot amber and red. A moment opens that minute in Explore. For a server or host that stopped reporting, Why, as the agent sees it, says whether the agent cannot reach it, is refused, or stopped, with its error and the servers that went silent with it.",
    },
    {
      id: "fix",
      icon: "action",
      title: "What it means and how to fix",
      says: "Why it matters, in the rule's words, and the steps in order with scripts to copy.",
    },
    {
      id: "logs",
      icon: "text",
      title: "Logs around this",
      says: "Warnings and worse of its block and the related ones, from an hour before. A line opens its minute in Explore.",
      advanced: true,
    },
    {
      id: "side",
      icon: "list",
      title: "Timeline, rule, and blocks",
      says: "Each event with the messages it sent, the rule's levels, and the blocks it touches with their health. A block opens its page.",
      advanced: true,
    },
  ],
  read: readAlert,
  more: {
    flow: ["Veyra's rules, every minute", "An alert when a measure crosses a level", "Resolved when it is back"],
    terms: [
      { term: "Critical", meaning: "Act now. Channels are told at once." },
      { term: "Warning", meaning: "Needs care soon; nobody is harmed if it waits a day." },
      { term: "Ignore", meaning: "Stop alerting on this line or target for a while; it ends by itself." },
    ],
    guide,
  },
};
