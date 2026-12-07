import type { HomeSnapshot } from "../api/types";

/**
 * The open alerts of an environment, as every look's shell shows them beside Alerts. Advice is left out: it is a
 * recommendation that counts against nothing (ADR 0061).
 */
export interface AlertCounts {
  /** Open critical alerts. */
  critical: number;
  /** Open warnings. */
  warning: number;
  /** The same in words, for screen readers. */
  words: string;
}

/**
 * The open alerts of the chosen environment, in numbers and in words. The server counts them in the snapshot.
 *
 * @param snapshot - The latest snapshot, or null before it arrives.
 * @returns The counts and a sentence for screen readers, or null without a snapshot.
 */
export function alertCounts(snapshot: HomeSnapshot | null): AlertCounts | null {
  if (!snapshot) {
    return null;
  }

  const { critical, warning } = snapshot.counts;
  const parts = [
    critical > 0 ? `${critical} critical` : "",
    warning > 0 ? `${warning} ${warning === 1 ? "warning" : "warnings"}` : "",
  ].filter(Boolean);

  return { critical, warning, words: parts.length === 0 ? "No open alerts" : parts.join(", ") };
}
