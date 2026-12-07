import { ApiError } from "../api/client";
import type { LogQueryRefusal } from "../api/types";
import { sliceHref } from "../time/sliceHref";

/**
 * The refusal in a failed read of logs: the server answers `422` with hints instead of running a query that would
 * check too many lines one by one (ADR 0060).
 *
 * @param failure - What the read threw.
 * @returns The refusal, or null when the read failed otherwise.
 */
export function refusalOf(failure: unknown): LogQueryRefusal | null {
  if (!(failure instanceof ApiError) || failure.status !== 422) {
    return null;
  }

  const body = (typeof failure.body === "object" && failure.body !== null ? failure.body : {}) as {
    title?: unknown;
    hints?: unknown;
    rangeSeconds?: unknown;
  };

  return {
    title: typeof body.title === "string" ? body.title : failure.message,
    hints: Array.isArray(body.hints) ? body.hints.filter((hint): hint is string => typeof hint === "string") : [],
    rangeSeconds: typeof body.rangeSeconds === "number" && body.rangeSeconds > 0 ? body.rangeSeconds : null,
  };
}

/**
 * A range as the narrowing button says it: "the last 2 hours", "the last 45 minutes".
 *
 * @param seconds - The range's length.
 * @returns The words.
 */
export function rangeWords(seconds: number): string {
  const unit = (count: number, word: string) => `the last ${count === 1 ? word : `${count} ${word}s`}`;

  if (seconds >= 86_400 && seconds % 86_400 === 0) {
    return unit(seconds / 86_400, "day");
  }

  if (seconds >= 3_600 && seconds % 3_600 === 0) {
    return unit(seconds / 3_600, "hour");
  }

  if (seconds >= 60) {
    return unit(Math.floor(seconds / 60), "minute");
  }

  return unit(Math.max(1, Math.floor(seconds)), "second");
}

/**
 * The address of the same view over the longest range that would fit, ending where the refused read ended: a window
 * of its own, as a chart's slice is (VEY-180), so Back widens it again.
 *
 * @param rangeSeconds - The range the server named; null when none would fit.
 * @param to - The end of the refused read.
 * @param pathname - The screen's path.
 * @param params - The address's parameters now, whose view stays.
 * @returns The address, or null without a range.
 */
export function narrowHref(
  rangeSeconds: number | null,
  to: Date,
  pathname: string,
  params: URLSearchParams,
): string | null {
  if (rangeSeconds === null) {
    return null;
  }

  return sliceHref(
    pathname,
    { from: new Date(to.getTime() - rangeSeconds * 1000).toISOString(), to: to.toISOString() },
    params,
  );
}
