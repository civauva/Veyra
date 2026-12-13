import type { AssistantEntry } from "../assistant/entry";
import type { LogRule } from "../api/types";

/** Where the guide is, for "More about this page". */
const guide =
  "https://github.com/civauva/Veyra/blob/main/docs/adr/0060-log-queries-to-replace-seq.md#5-alerts-on-log-queries";

/**
 * The Assistant's entry for an alert rule on a log query (ADR 0071): the rule's form, a preview of how often it would
 * have fired, what it costs, and how it reads in Simple. A new rule has no data; a saved one is the rule as read.
 */
export const logRuleAssistant: AssistantEntry<LogRule> = {
  route: "log-rule",
  name: "Log rule",
  purpose: "An alert rule on your own log query: what it counts, when it alerts, and who hears it.",
  question: (rule) => `When does ${rule.name} alert, and how often would it have?`,
  parts: [
    {
      id: "head",
      icon: "text",
      title: "The rule",
      says: "Its name, and whether you may change it. A query that no longer parses is said here.",
    },
    {
      id: "form",
      icon: "settings",
      title: "The rule's form",
      says: "Name, query, condition, window, level, what it is on, its channels, and what its alert means and how to fix it. Editors save, change, and delete it.",
    },
    {
      id: "preview",
      icon: "chart",
      title: "Preview",
      says: "The lines the query matched in the last 24 hours, in windows of the rule's length, with its count as a line across. A bar opens its lines in Explore.",
    },
    {
      id: "cost",
      icon: "figures",
      title: "Cost",
      says: "How the rule is counted as lines arrive, how many rules there are of the limit, and its version.",
      advanced: true,
    },
    {
      id: "simple",
      icon: "state",
      title: "In Simple",
      says: "How the Alerts screen's Simple view shows the rule: its name, whether its alert is open, and when it last would have fired.",
    },
  ],
  more: {
    flow: ["A line is written", "Matched against the rule as it arrives", "Counted per minute, checked every 30 s"],
    terms: [
      { term: "Window", meaning: "How far back the rule counts lines each time it checks." },
      { term: "Condition", meaning: "More or fewer lines in a window than the count you set." },
      { term: "Channels", meaning: "Who hears it; none picked tells every channel that wants its level." },
    ],
    guide,
  },
};
