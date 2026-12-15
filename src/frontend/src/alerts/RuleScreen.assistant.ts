import type { AssistantEntry, PageReading } from "../assistant/entry";
import type { AlertListItem, AlertRule } from "../api/types";
import { ruleName } from "./ruleWords";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/architecture/alerting.md#the-built-in-rules";

/** What the rule's page holds once its open alerts are read. */
export interface RulePageData {
  /** The rule. */
  rule: AlertRule;
  /** Its open alerts, of the subject the address names or of every subject, the worst first. */
  open: AlertListItem[];
}

/**
 * How a rule stands now, from its open alerts: the worst level open. Advice is never urgent, so it never tints the line
 * (ADR 0061).
 *
 * @param data - The rule and its open alerts.
 * @returns The line, and the open alerts to start at when one is at Warning or worse.
 */
export function readRule({ open }: RulePageData): PageReading {
  const criticals = open.filter((alert) => alert.severity === "Critical").length;
  const warnings = open.filter((alert) => alert.severity === "Warning").length;

  if (criticals > 0) {
    return {
      verdict: {
        headline: `${criticals} critical open.`,
        text: "Each opens what happened there and how to fix it.",
        tone: "bad",
      },
      start: "open",
    };
  }

  if (warnings > 0) {
    return {
      verdict: {
        headline: warnings === 1 ? "One warning open." : `${warnings} warnings open.`,
        text: `Nothing critical; ${warnings === 1 ? "it needs" : "they need"} care soon.`,
        tone: "warn",
      },
      start: "open",
    };
  }

  return {
    verdict: {
      headline: "Nothing open needs you.",
      text: open.length > 0 ? "Only advice is open, never urgent." : "No alert of this rule is open.",
      tone: "ok",
    },
  };
}

/**
 * The Assistant's entry for a rule's page (ADR 0071): what the rule measures and its levels, what a finding means and
 * how to fix it, its open alerts, and what people ignored of it.
 */
export const ruleAssistant: AssistantEntry<RulePageData> = {
  route: "rule",
  name: "Rule",
  purpose: "One built-in rule: what it measures, where its levels stand, and how to fix what it finds.",
  question: ({ rule }) => `What does ${ruleName(rule).toLowerCase()} find, and how is it fixed?`,
  parts: [
    {
      id: "head",
      icon: "alert",
      title: "The rule",
      says: "What it measures and its levels as this installation sets them. The count opens the rule's alerts of 30 days; a subject opens its page.",
    },
    {
      id: "fix",
      icon: "action",
      title: "What it means and how to fix",
      says: "Why a finding matters, and the steps in order with scripts to copy. Veyra never runs them.",
    },
    {
      id: "open",
      icon: "list",
      title: "Open alerts",
      says: "The rule's alerts open now, the worst first. Each opens what happened and how to fix it.",
    },
    {
      id: "ignored",
      icon: "settings",
      title: "Ignored",
      says: "Lines and targets someone ignored, with when it ends. Stop ignoring alerts on them again.",
      advanced: true,
    },
  ],
  read: readRule,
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
