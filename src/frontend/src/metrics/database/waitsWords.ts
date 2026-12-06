import type { WaitRow } from "../../api/client";
import type { MetricRange } from "../../api/types";
import { stepBounds, type TableSort } from "../../ui/instruments";
import { rangeLengthMs } from "../metricRange";

/**
 * The words and the arithmetic of a SQL Server's Waits area (ADR 0058, sketch a4 of VEY-181): what the server waited
 * for, against its usual, in plain words; how many steps the heat map asks for; and the statements' order as the server
 * names it. Pure, so it is tested without a screen.
 */

/** The search parameter of the cells picked on the heat map, `from~to~TYPE,TYPE`; other screens link with it. */
export const waitsPickKey = "cells";

/** The search parameter of the heat map's rows: `category` for a row per category, a row per wait type without it. */
export const waitsGroupKey = "waitsBy";

/**
 * The search parameter of the statements' order, as `waited.desc`. Its own, not Queries' `sort`, which a change of
 * area carries along and the waits read would refuse.
 */
export const waitsSortKey = "waitsSort";

/** The statements' order when the address names none, or one the waits read cannot sort by: the most waited first. */
export const mostWaited: TableSort = { key: "waited", direction: "desc" };

/** The columns the waits read sorts the statements by, as the server names them. */
const waitColumns: readonly string[] = ["waited", "runs", "average", "longest", "sessions", "plans"];

/** What each category of waits means and what usually fixes it, for whoever owns the application. */
const categories: Record<string, { words: string; noun: string; fix: string }> = {
  Lock: {
    words: "Sessions wait for a lock another session holds",
    noun: "locks",
    fix: "Find the session that holds the locks on Blocking, and keep its transactions short.",
  },
  "Disk I/O": {
    words: "Reads wait for pages from disk",
    noun: "the disk",
    fix: "Add the index the busiest reads miss, or give SQL Server more memory.",
  },
  "Buffer IO": {
    words: "Reads wait for pages from disk",
    noun: "the disk",
    fix: "Add the index the busiest reads miss, or give SQL Server more memory.",
  },
  CPU: {
    words: "Queries wait for a turn on the CPU",
    noun: "the CPU",
    fix: "Tune the statements that read the most, or give the server more CPUs.",
  },
  Parallelism: {
    words: "Threads of one query wait for each other",
    noun: "parallel threads",
    fix: "Raise the cost threshold for parallelism, or index the large scans.",
  },
  "Log write": {
    words: "Commits wait for the log to reach the disk",
    noun: "the log",
    fix: "Commit in larger batches, or move the log to a faster disk.",
  },
  Network: {
    words: "SQL Server waits for applications to take their rows",
    noun: "the applications",
    fix: "Read results at once in the application, or return fewer rows.",
  },
  Memory: {
    words: "Queries wait for memory to run",
    noun: "memory",
    fix: "Fix the row estimates of the queries that ask for large grants, or add memory.",
  },
  "Page contention": {
    words: "Requests wait for the same page in memory",
    noun: "busy pages",
    fix: "Spread inserts over the index, or add tempdb data files.",
  },
  Latch: {
    words: "Requests wait for SQL Server's internal structures",
    noun: "internal structures",
    fix: "Look at heavy parallelism and busy caches.",
  },
  Availability: {
    words: "Commits wait for a replica to confirm them",
    noun: "the replicas",
    fix: "Check the network and the log disk of the secondary replica.",
  },
  Backup: {
    words: "Backups wait for their target",
    noun: "backups",
    fix: "Move backups to a faster target, or out of busy hours.",
  },
  External: {
    words: "SQL Server waits for Windows or a linked server",
    noun: "outside calls",
    fix: "Look at linked servers and calls to the operating system.",
  },
};

/** One category's share of all waiting, now and in the window before. */
export interface CategoryShare {
  /** The category, as SQL Server's waits are grouped, such as `Lock`. */
  category: string;
  /** The seconds waited in the range. */
  seconds: number;
  /** Its share of all waiting in the range, from 0 to 1. */
  share: number;
  /** The seconds waited in the window before, or null when that window is unknown. */
  usualSeconds: number | null;
  /** Its share of all waiting in the window before, or null when that window is unknown. */
  usualShare: number | null;
}

/**
 * A category in words: what its waits mean, a noun for a sentence, and what usually fixes it.
 *
 * @param category - The category, such as `Lock`.
 * @returns The words; a plain fallback for a category without words of its own.
 */
export function categoryWords(category: string): { words: string; noun: string; fix: string } {
  return (
    categories[category] ?? {
      words: `Sessions wait for ${category.toLowerCase()}`,
      noun: category.toLowerCase(),
      fix: "Open the wait types below to see what causes it.",
    }
  );
}

/**
 * The window just before a range, as long as it, for the usual to compare with.
 *
 * @param range - The range.
 * @param now - The time now, in milliseconds, where a preset ends.
 * @returns The window before, written `from~to`.
 */
export function windowBefore(range: MetricRange, now: number): MetricRange {
  const split = range.indexOf("~");
  const end = split < 0 ? now - rangeLengthMs(range) : Date.parse(range.slice(0, split));
  const start = end - rangeLengthMs(range);

  return `${new Date(start).toISOString()}~${new Date(end).toISOString()}`;
}

/**
 * The steps the heat map asks for: as many as its pixels allow, but never finer than an hour once the range holds
 * twelve hours, so a week reads as waits by hour (sketch a4), within the instruments' bounds.
 *
 * @param range - The range.
 * @param pixelSteps - The steps the map's width allows.
 * @returns The steps to ask the server for.
 */
export function waitSteps(range: MetricRange, pixelSteps: number): number {
  const hours = Math.ceil(rangeLengthMs(range) / 3_600_000);

  return Math.max(stepBounds.least, Math.min(pixelSteps, Math.max(hours, stepBounds.least)));
}

/**
 * The statements' order the table shows: the address's, when the waits read can sort by it, else the most waited first.
 * An order carried from another table, or an edited address, is never sent on.
 *
 * @param sort - The order in the address, or null.
 * @returns The order the server sorts by and the headings show.
 */
export function waitTableSort(sort: TableSort | null): TableSort {
  return sort && waitColumns.includes(sort.key) ? sort : mostWaited;
}

/**
 * The statements' order as the waits read names it: a heading's `waited.desc` becomes `-waited`, `runs.asc` becomes
 * `runs`. The table writes its order in the address in the instruments' way; the server takes its own names.
 *
 * @param sort - The order in the address, or null for the most waited first.
 * @returns The `sort` parameter of the read.
 */
export function waitSort(sort: TableSort | null): string {
  const known = waitTableSort(sort);

  return known.direction === "desc" ? `-${known.key}` : known.key;
}

/**
 * Each category's share of all waiting, the most first as the server ranked the rows, with its usual from the window
 * before. Rows of wait types add up into their category.
 *
 * @param now - The rows of the range.
 * @param before - The rows of the window before, or null when unknown.
 * @returns The categories, the most waited first.
 */
export function categoryShares(now: WaitRow[], before: WaitRow[] | null): CategoryShare[] {
  const totals = sumByCategory(now);
  const usual = before ? sumByCategory(before) : null;
  const all = [...totals.values()].reduce((sum, seconds) => sum + seconds, 0);
  const allBefore = usual ? [...usual.values()].reduce((sum, seconds) => sum + seconds, 0) : 0;

  return [...totals.entries()].map(([category, seconds]) => {
    const usualSeconds = usual ? (usual.get(category) ?? 0) : null;

    return {
      category,
      seconds,
      share: all > 0 ? seconds / all : 0,
      usualSeconds,
      usualShare: usualSeconds === null ? null : allBefore > 0 ? usualSeconds / allBefore : 0,
    };
  });
}

/** The seconds per category, in the order the rows came. */
function sumByCategory(rows: WaitRow[]): Map<string, number> {
  const totals = new Map<string, number>();

  for (const row of rows) {
    totals.set(row.category, (totals.get(row.category) ?? 0) + row.seconds);
  }

  return totals;
}

/**
 * How many times its usual a value is, when it is clearly more: one and a half times or more.
 *
 * @param value - The value now.
 * @param usual - The usual, or null when unknown.
 * @returns The times, rounded to a whole number from 2, or null when it is not clearly above its usual.
 */
export function timesUsual(value: number, usual: number | null): number | null {
  if (usual === null || usual <= 0) {
    return null;
  }

  const times = value / usual;

  // A hair below 1.5 from floating point still counts as one and a half times.
  if (times < 1.5 - 1e-9) {
    return null;
  }

  return times >= 2 ? Math.round(times) : Math.round(times * 10) / 10;
}

/**
 * The Waits area's sentence (ADR 0058, Simple): what the server waited for most, against its usual, and the fix.
 *
 * @param server - The server's name.
 * @param during - The range in words that start a sentence, as "Over the last 7 days".
 * @param shares - The categories, the most waited first.
 * @returns One or two sentences.
 */
export function waitsSentence(server: string, during: string, shares: CategoryShare[]): string {
  const top = shares[0];

  if (!top || top.seconds <= 0) {
    return `${during}, ${server} waited for nothing worth a look.`;
  }

  const words = categoryWords(top.category);
  const percent = `${Math.round(top.share * 100)}%`;
  const times = timesUsual(top.share, top.usualShare);
  const usual =
    times !== null
      ? `, ${times} times its usual ${Math.round((top.usualShare ?? 0) * 100)}%`
      : top.usualShare !== null
        ? ", about as usual"
        : "";
  const lead = `${during}, ${server} waited mostly for ${words.noun}: ${percent} of all waiting${usual}.`;

  return times !== null ? `${lead} ${words.fix}` : lead;
}

/**
 * The wait types a pick stands for: a row per type names itself; a row per category names its types, which only the
 * heat map's answer knows. A category is never sent as a type, so until the map answers, or when it lacks the picked
 * categories, the pick names nothing yet.
 *
 * @param picked - The picked rows' keys.
 * @param rows - The heat map's rows, or null before its answer.
 * @param group - Whether the map has a row per wait type or per category.
 * @returns The wait types for the statements read, or null while they are unknown.
 */
export function pickTypes(picked: string[], rows: WaitRow[] | null, group: "type" | "category"): string[] | null {
  if (group === "type") {
    return picked;
  }

  const types = picked.flatMap((key) => rows?.find((row) => row.key === key)?.types ?? []);

  return types.length > 0 ? [...new Set(types)] : null;
}

/** Where a kind of waiting leads in Simple: the area that shows its cause, with that area's own order. */
export interface CategoryLead {
  /** The area of the server, such as `blocking`. */
  area: string;
  /** The area's own query, such as Queries' order. */
  query?: Record<string, string>;
  /** Where it leads, in a few words. */
  says: string;
}

/**
 * Where a kind of waiting leads (ADR 0058: a figure opens what it sums up): locks to Blocking, the disk and memory to
 * the statements that read the most, the CPU to those that use the most of it, and anything else to the sessions
 * waiting now on Live.
 *
 * @param category - The category, such as `Lock`.
 * @returns The lead.
 */
export function categoryLead(category: string): CategoryLead {
  switch (category) {
    case "Lock":
      return { area: "blocking", says: "See who holds the locks on Blocking" };
    case "Disk I/O":
    case "Buffer IO":
    case "Memory":
    case "Page contention":
      return { area: "queries", query: { sort: "reads.desc" }, says: "See the statements that read the most" };
    case "CPU":
    case "Parallelism":
      return { area: "queries", query: { sort: "cpu.desc" }, says: "See the statements that use the most CPU" };
    default:
      return { area: "live", says: "See the sessions waiting now on Live" };
  }
}
