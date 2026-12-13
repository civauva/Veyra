import { Link } from "react-router";

import "./settings.css";

/** Props for {@link RuleOnly}. */
export interface RuleOnlyProps {
  /** The cards the server listed for the rule: the rule's own, then its runbook's. */
  groups: string[];
}

/**
 * The title of Settings opened at one alert rule from an alert's link (VEY-235): "The log backup age rule".
 *
 * @param groups - The cards the server listed for the rule; the first is the rule's own.
 * @returns The title, or "The rule" before the listing arrives.
 */
export function ruleOnlyTitle(groups: string[]): string {
  const own = groups.find((group) => group !== "Runbooks");

  return own ? `The ${own.toLowerCase()} rule` : "The rule";
}

/**
 * The line under that title: only this rule's settings are shown, and the way back to every rule.
 *
 * @param props - The cards listed.
 * @returns The line.
 */
export function RuleOnly({ groups }: RuleOnlyProps) {
  return (
    <span className="settings-rule-only">
      Only the settings of {ruleOnlyTitle(groups).replace(/^The /, "the ")}: when it warns, when it is critical, and
      whether it runs. <Link to="/settings?section=Rules">Every rule</Link>
    </span>
  );
}
