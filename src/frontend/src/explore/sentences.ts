import { formatCount, formatSpan } from "../logs/format";

/*
 * Explore's one sentence per tab (ADR 0058): what the query found in the range, and what needs a look, said from the
 * counts the server sends.
 */

/** A minute's slack: a window that ends this close to now ends now. */
const nowSlack = 60_000;

/** Windows that read as "the last …", by length in minutes. */
const lastWords: [number, string][] = [
  [15, "15 minutes"],
  [60, "hour"],
  [360, "6 hours"],
  [1440, "24 hours"],
  [10_080, "7 days"],
  [43_200, "30 days"],
];

/**
 * The window in words: "in the last 24 hours" for a range that ends now, its clocks otherwise.
 *
 * @param from - The start of the window.
 * @param to - The end of the window.
 * @param now - Now.
 * @returns The words, after "found".
 */
export function windowWords(from: Date, to: Date, now: Date): string {
  const minutes = Math.round((to.getTime() - from.getTime()) / 60_000);
  const last = lastWords.find(([length]) => length === minutes);

  if (last && Math.abs(now.getTime() - to.getTime()) <= nowSlack) {
    return `in the last ${last[1]}`;
  }

  return `in ${formatSpan(from, to)}`;
}

/**
 * A count with its noun, one or many.
 *
 * @param count - How many.
 * @param noun - The noun for one.
 * @returns For example `1 line` or `212 lines`.
 */
function counted(count: number, noun: string): string {
  return `${formatCount(count)} ${noun}${count === 1 ? "" : "s"}`;
}

/**
 * The Logs tab's sentence: how many lines the query matches in the window, and how many are errors.
 *
 * @param total - The lines that match.
 * @param errors - Those at Error or worse.
 * @param window - The window in words, from {@link windowWords}.
 * @param query - Whether a query narrows the lines.
 * @returns The sentence.
 */
export function logSentence(total: number, errors: number, window: string, query: boolean): string {
  if (total === 0) {
    return query ? `No line matches the query ${window}.` : `No line arrived ${window}.`;
  }

  const found = query
    ? `${counted(total, "line")} ${total === 1 ? "matches" : "match"} the query ${window}.`
    : `${counted(total, "line")} arrived ${window}.`;

  if (errors === 0) {
    return `${found} None is an error.`;
  }

  return `${found} ${errors === total ? (total === 1 ? "It is an error." : "All are errors.") : `${formatCount(errors)} ${errors === 1 ? "is an error" : "are errors"}.`}`;
}

/**
 * The Traces tab's sentence: how many requests the query matches in the window, and how many failed.
 *
 * @param traces - The requests that match.
 * @param failed - Those that failed.
 * @param window - The window in words, from {@link windowWords}.
 * @param query - Whether a query narrows the requests.
 * @param more - Whether more matched than were counted, past the count's bound (ADR 0057).
 * @returns The sentence.
 */
export function traceSentence(traces: number, failed: number, window: string, query: boolean, more = false): string {
  if (traces === 0) {
    return query ? `No request matches the query ${window}.` : `No request arrived ${window}.`;
  }

  const number = more ? `More than ${counted(traces, "request")}` : counted(traces, "request");
  const found = query
    ? `${number} ${traces === 1 && !more ? "matches" : "match"} the query ${window}.`
    : `${number} arrived ${window}.`;

  return failed === 0 ? `${found} None failed.` : `${found} ${formatCount(failed)} failed; they are listed first.`;
}

/**
 * A tab's count as the tab shows it: "212", or the count with a plus, such as "3,200+", past its bound.
 *
 * @param count - How many were counted.
 * @param more - Whether more match.
 * @returns The count in words.
 */
export function countWords(count: number, more: boolean): string {
  return `${formatCount(count)}${more ? "+" : ""}`;
}
