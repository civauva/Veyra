import type { LogEntry, LogQueryTerm } from "../api/types";
import { groupAttributes } from "../logs/attributeGroups";

/** How many attributes an opened line shows: those that matter, not every one (ADR 0058). */
const mattering = 4;

/** The stack trace, which is long and has its frames in the inspector, not among a few attributes. */
const leftOut: ReadonlySet<string> = new Set(["exception.stacktrace"]);

/** One attribute an opened line shows. */
export interface Shown {
  /** Its key. */
  key: string;
  /** Other keys with the same value. */
  also: string[];
  /** Its value. */
  value: string;
}

/**
 * The attributes that matter about a line: those the query names first, since the person asked about them, then the
 * error's, the request's, and the others in the inspector's order, leaving out what the line shows elsewhere.
 *
 * @param entry - The line.
 * @param terms - The query's terms.
 * @returns At most four attributes.
 */
export function matteringAttributes(entry: LogEntry, terms: readonly LogQueryTerm[]): Shown[] {
  const asked = terms
    .filter((term) => term.field === "attribute" && term.key && term.key in entry.attributes)
    .map((term) => ({ key: term.key ?? "", also: [], value: entry.attributes[term.key ?? ""] ?? "" }));
  const rest = groupAttributes(entry, false, leftOut)
    .flatMap((group) => group.rows)
    .map((row) => ({ key: row.keys[0] ?? "", also: row.keys.slice(1), value: row.value }))
    .filter((row) => !asked.some((one) => one.key === row.key || row.also.includes(one.key)));

  return [...asked, ...rest].slice(0, mattering);
}
