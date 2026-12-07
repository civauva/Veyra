import { api } from "../api/client";
import type { AlertRule, AlertSeverity, LogRule, LogRuleKey, LogRuleSeverity } from "../api/types";
import { severityWord } from "../home/homeFormat";
import type { Guidance } from "./ruleGuidance";

/*
 * Words of the rules people write on their own log queries (ADR 0060 section 5). Their alerts carry `log:` and the
 * rule's ID as their rule, so, as the catalog rules do, they word themselves from the rules the API sends: the name,
 * the window, and whether too many or too few lines alert. Until the rules have answered, an alert reads "A log rule".
 */

let rules = new Map<string, LogRule>();
let loading: Promise<void> | null = null;

/**
 * Whether a rule is one written on a log query, so a caller words it from that rule.
 *
 * @param rule - The rule.
 * @returns True for `log:` and an ID.
 */
export function isLogRule(rule: AlertRule): rule is LogRuleKey {
  return rule.startsWith("log:");
}

/**
 * The ID of a rule on a log query from its alerts' rule name.
 *
 * @param rule - `log:` and the ID.
 * @returns The ID.
 */
export function logRuleId(rule: LogRuleKey): string {
  return rule.slice("log:".length);
}

/**
 * Loads the rules quietly: until they answer, and if they fail, their alerts read "A log rule". Unlike the catalog,
 * the rules change, so every call after the last one settled reads them again.
 *
 * @returns A promise that settles when the rules are loaded or failed.
 */
export function loadLogRules(): Promise<void> {
  loading ??= Promise.resolve()
    .then(() => api.logRules())
    .then((list) => setLogRules(list.rules))
    .catch(() => undefined)
    .finally(() => {
      loading = null;
    });

  return loading;
}

/**
 * Sets the rules, as the API sent them; tests set them directly.
 *
 * @param list - The rules.
 */
export function setLogRules(list: LogRule[]): void {
  rules = new Map(list.map((rule) => [rule.rule, rule]));
}

/**
 * Remembers one rule just saved, so its alerts read its new words at once.
 *
 * @param rule - The rule as saved.
 */
export function rememberLogRule(rule: LogRule): void {
  rules = new Map(rules).set(rule.rule, rule);
}

/**
 * A rule as last read.
 *
 * @param rule - The alerts' rule name.
 * @returns The rule, or undefined until the rules have answered or after it was deleted.
 */
export function findLogRule(rule: LogRuleKey): LogRule | undefined {
  return rules.get(rule);
}

/**
 * A rule's name.
 *
 * @param rule - The alerts' rule name.
 * @returns For example `Billing charges failing`, or `A log rule` until the rules have answered.
 */
export function logRuleName(rule: LogRuleKey): string {
  return rules.get(rule)?.name ?? "A log rule";
}

/**
 * A count of lines.
 *
 * @param value - The lines.
 * @returns For example `1 line` or `1,204 lines`.
 */
export function formatLines(value: number): string {
  const whole = Math.round(value);

  return whole === 1 ? "1 line" : `${whole.toLocaleString("en-US")} lines`;
}

/**
 * A window in whole minutes.
 *
 * @param minutes - The minutes.
 * @returns For example `1 minute` or `5 minutes`.
 */
export function formatMinutes(minutes: number): string {
  const whole = Math.round(minutes);

  return whole === 1 ? "1 minute" : `${whole} minutes`;
}

/**
 * How a rule compares, in words before its count.
 *
 * @param rule - The rule.
 * @returns `more than` or `fewer than`.
 */
export function comparisonWords(rule: Pick<LogRule, "comparison">): string {
  return rule.comparison === "below" ? "fewer than" : "more than";
}

/**
 * The title of a rule's alert: what it counted.
 *
 * @param rule - The alerts' rule name.
 * @param value - The lines: the latest while open, the worst once resolved.
 * @param resolved - Whether the alert resolved.
 * @returns For example `Billing charges failing: 12 lines in 5 minutes`.
 */
export function logRuleTitle(rule: LogRuleKey, value: number, resolved: boolean): string {
  const entry = rules.get(rule);
  const window = entry ? ` in ${formatMinutes(entry.windowMinutes)}` : "";

  return resolved
    ? `${logRuleName(rule)} counted ${formatLines(value)}${window}`
    : `${logRuleName(rule)}: ${formatLines(value)}${window}`;
}

/**
 * A rule as one short line.
 *
 * @param rule - The alerts' rule name.
 * @param threshold - Its count.
 * @returns For example `Billing charges failing · more than 5 lines in 5 min`.
 */
export function logRuleSummary(rule: LogRuleKey, threshold: number): string {
  const entry = rules.get(rule);

  if (!entry) {
    return `${logRuleName(rule)} · ${formatLines(threshold)}`;
  }

  return `${entry.name} · ${comparisonWords(entry)} ${formatLines(threshold)} in ${entry.windowMinutes} min`;
}

/**
 * A rule in one sentence.
 *
 * @param rule - The alerts' rule name.
 * @param severity - Its level.
 * @param threshold - Its count.
 * @returns The sentence.
 */
export function logRuleSentence(rule: LogRuleKey, severity: AlertSeverity, threshold: number): string {
  const entry = rules.get(rule);

  if (!entry) {
    return `A rule on a log query: ${severityWord(severity)} at ${formatLines(threshold)}.`;
  }

  return (
    `A rule on a log query: ${severityWord(severity)} when ${comparisonWords(entry)} ${formatLines(threshold)} ` +
    `match ${entry.query} in ${formatMinutes(entry.windowMinutes)}.`
  );
}

/**
 * What a rule counts.
 *
 * @param rule - The alerts' rule name.
 * @returns For example `Lines matching service:billing AND level>=error in 5 minutes`.
 */
export function logRuleMeasures(rule: LogRuleKey): string {
  const entry = rules.get(rule);

  return entry
    ? `Lines matching ${entry.query} in ${formatMinutes(entry.windowMinutes)}`
    : "Lines matching a log query";
}

/**
 * What a rule's alert means and how to fix it, in the words of whoever wrote the rule.
 *
 * @param rule - The alerts' rule name.
 * @returns The guidance, or null until the rules have answered.
 */
export function logRuleGuidance(rule: LogRuleKey): Guidance | null {
  const entry = rules.get(rule);

  return entry ? { meaning: entry.meaning, steps: [{ text: entry.fix, script: null }] } : null;
}

/**
 * A level as an alert shows it, from the level the editor sends.
 *
 * @param severity - `critical`, `warning`, or `advice`.
 * @returns `Critical`, `Warning`, or `Advice`.
 */
export function alertSeverityOf(severity: LogRuleSeverity): AlertSeverity {
  switch (severity) {
    case "critical":
      return "Critical";
    case "warning":
      return "Warning";
    case "advice":
      return "Advice";
  }
}
