import type { AlertSeverity } from "../api/types";

/*
 * The three alert levels (ADR 0061), shared by every screen: Critical (red) means act now and is sent at once, Warning
 * (amber) needs care and nobody is harmed if it waits a day, Advice (blue) is a recommendation that is never sent and
 * never counts against health.
 */

/** Every level, the worst first. */
export const alertLevels: readonly AlertSeverity[] = ["Critical", "Warning", "Advice"];

/** The tone of a level on a pill, a dot, or a mark: red, amber, or blue. */
export type LevelTone = "bad" | "warn" | "advice";

/**
 * The tone of a level.
 *
 * @param severity - The level.
 * @returns `bad` (red) for critical, `warn` (amber) for warning, `advice` (blue) for advice.
 */
export function levelTone(severity: AlertSeverity): LevelTone {
  switch (severity) {
    case "Critical":
      return "bad";
    case "Warning":
      return "warn";
    case "Advice":
      return "advice";
  }
}

/**
 * The weather picture of a level: a storm when critical, showers at warning, a cloud for advice.
 *
 * @param severity - The level.
 * @returns The picture's kind.
 */
export function levelWeather(severity: AlertSeverity): "storm" | "shower" | "cloud" {
  switch (severity) {
    case "Critical":
      return "storm";
    case "Warning":
      return "shower";
    case "Advice":
      return "cloud";
  }
}

/**
 * How bad a level is, to compare two.
 *
 * @param severity - The level.
 * @returns 3 for critical, 2 for warning, 1 for advice, as the server stores them.
 */
export function levelRank(severity: AlertSeverity): number {
  switch (severity) {
    case "Critical":
      return 3;
    case "Warning":
      return 2;
    case "Advice":
      return 1;
  }
}

/**
 * What a level obliges anyone to do, for help text and legends.
 *
 * @param severity - The level.
 * @returns One sentence.
 */
export function levelMeaning(severity: AlertSeverity): string {
  switch (severity) {
    case "Critical":
      return "Critical: users are hurt or data is at risk now. Act now; channels are told at once.";
    case "Warning":
      return "Warning: needs care, but nobody is harmed if it waits a day.";
    case "Advice":
      return "Advice: a recommendation. It is never sent and never counts against health.";
  }
}

/** A rule's thresholds, one per level it has, as the API sends them; null or left out for a level it lacks. */
export interface LevelThresholds {
  /** Where it gives advice. */
  adviceThreshold?: number | null;
  /** Where it raises a warning. */
  warningThreshold: number | null;
  /** Where it raises a critical alert. */
  criticalThreshold: number | null;
}

/**
 * The levels a rule has, each with its threshold, the lowest first (ADR 0061): a rule has one to three.
 *
 * @param rule - The rule's thresholds.
 * @returns For the error-rate rule, warning at 1 % and critical at 5 %; for a filling disk, advice, warning, critical.
 */
export function levelThresholds(rule: LevelThresholds): { severity: AlertSeverity; threshold: number }[] {
  const levels: { severity: AlertSeverity; threshold: number | null | undefined }[] = [
    { severity: "Advice", threshold: rule.adviceThreshold },
    { severity: "Warning", threshold: rule.warningThreshold },
    { severity: "Critical", threshold: rule.criticalThreshold },
  ];

  return levels.flatMap(({ severity, threshold }) =>
    threshold === null || threshold === undefined ? [] : [{ severity, threshold }],
  );
}
