import type { AlertListItem } from "../api/types";
import { alertTitle } from "../alerts/ruleWords";
import type { FigureReading, PageReading, Tone } from "../assistant/entry";

/*
 * What the Assistant's entries of the metric pages share (ADR 0070): how open alerts and figures make the verdict, and
 * what the state part says. Each entry words its own figures.
 */

/** The order of tones, worst last. */
const toneOrder: Tone[] = ["none", "ok", "warn", "bad"];

/**
 * The worse of two tones.
 *
 * @param a - One tone.
 * @param b - The other.
 * @returns The worse.
 */
export function worse(a: Tone, b: Tone): Tone {
  return toneOrder.indexOf(a) >= toneOrder.indexOf(b) ? a : b;
}

/**
 * An alert's title, as the alert list words it.
 *
 * @param alert - The alert.
 * @returns Its title.
 */
export function titleOf(alert: AlertListItem): string {
  return alertTitle(alert.rule, alert.block, alert.value, false);
}

/**
 * The open alerts that need the person, the critical first. Advice is never sent and never needs you now (ADR 0061),
 * so it is left out and named apart.
 *
 * @param alerts - The thing's open alerts; null while they are read.
 * @returns Its critical and warning alerts in that order.
 */
export function worstFirst(alerts: AlertListItem[] | null): AlertListItem[] {
  return (alerts ?? [])
    .filter((alert) => alert.severity === "Critical" || alert.severity === "Warning")
    .sort((a, b) => (b.severity === "Critical" ? 1 : 0) - (a.severity === "Critical" ? 1 : 0));
}

/**
 * How many of the open alerts are advice.
 *
 * @param alerts - The thing's open alerts; null while they are read.
 * @returns The count.
 */
export function adviceCount(alerts: AlertListItem[] | null): number {
  return (alerts ?? []).filter((alert) => alert.severity === "Advice").length;
}

/** How a page reads when it is well: its headline and the sentence after it. */
export interface WellWords {
  /** The headline when every figure is within its limit, such as "Answering well." */
  headline: string;
  /** The sentence after it, naming the figures. */
  text: string;
  /** What the page is doing when it copes with one risk or a figure to watch, such as "Answering". */
  coping: string;
}

/**
 * The verdict: the worst open alert first, then the worst of the figures the person sees, then the words for a page
 * that is well.
 *
 * @param open - The open alerts, the worst first.
 * @param judged - The figures that judge the page, in reading order.
 * @param well - The words for a page that copes.
 * @returns The verdict.
 */
export function verdictOf(open: AlertListItem[], judged: FigureReading[], well: WellWords): PageReading["verdict"] {
  const worst = open[0];
  const critical = open.filter((alert) => alert.severity === "Critical").length;
  const warnings = open.filter((alert) => alert.severity === "Warning").length;
  const worstFigure = judged.find((figure) => figure.tone === "bad") ?? judged.find((figure) => figure.tone === "warn");

  if (critical > 0 && worst) {
    return { headline: "Needs you now.", text: `${titleOf(worst)}.`, tone: "bad" };
  }

  if (warnings > 0 && worst) {
    return {
      headline: warnings === 1 ? `${well.coping}, one risk.` : `${well.coping}, ${warnings} risks.`,
      text: `The worst: ${titleOf(worst)}.`,
      tone: "warn",
    };
  }

  if (worstFigure) {
    return {
      headline: worstFigure.tone === "bad" ? "Close to a limit." : `${well.coping}, one figure to watch.`,
      text: worstFigure.says,
      tone: worstFigure.tone,
    };
  }

  // A figure no limit judges, because the limits are not read yet or its rule is off, cannot vouch for the page.
  if (judged.length === 0 || judged.some((figure) => figure.tone === "none")) {
    return {
      headline: "Nothing open.",
      text: "No open alert, but not every figure could be read against a limit yet.",
      tone: "none",
    };
  }

  return { headline: well.headline, text: well.text, tone: "ok" };
}

/**
 * What the state part says: whether anything is open, and where the line under the name leads.
 *
 * @param name - The thing's name.
 * @param open - Its open critical and warning alerts, the worst first.
 * @param advice - How many open advice it has, which never alert.
 * @returns The sentence.
 */
export function stateSays(name: string, open: AlertListItem[], advice = 0): string {
  const worst = open[0];
  const also =
    advice === 0
      ? ""
      : ` ${advice === 1 ? "One piece of advice waits" : `${advice} pieces of advice wait`} in its Advice; advice never alerts.`;

  return (
    (worst === undefined
      ? `${name} has no open alert that needs you, so the line under its name has nothing to ask of you.`
      : `${open.length === 1 ? "One open alert" : `${open.length} open alerts`}: ${titleOf(worst)}. The line under the name leads to it.`) +
    also
  );
}
