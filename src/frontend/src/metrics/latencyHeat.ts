import type { LatencyMap } from "../api/client";
import type { CellPick, HeatColumn, HeatLine, HeatRow } from "../ui/instruments";
import { clockOf, formatNumber } from "../ui/instruments/format";

/** A latency read drawn as a heat map: the steps across, the duration buckets from the slowest at the top. */
export interface LatencyHeat {
  /** One column per step, oldest first. */
  columns: HeatColumn[];
  /** One row per duration bucket, the slowest first; each row's key is its bucket's place in `boundsMs`. */
  rows: HeatRow[];
  /** The requests per row and column, as the server counted them. */
  counts: (number | null)[][];
  /** The 95th percentile of each step, through the rows. */
  line: HeatLine;
}

/** The top of a band that has no upper bound, an hour, for the reads that need a number. */
export const noUpperBoundMs = 3_600_000;

/**
 * A bucket bound short, as the map's row labels show it.
 *
 * @param milliseconds - The bound.
 * @returns For example `250 ms`, `1 s`, or `2.5 s`.
 */
export function boundWords(milliseconds: number): string {
  if (milliseconds < 1000) {
    return `${milliseconds} ms`;
  }

  return `${Number((milliseconds / 1000).toFixed(1))} s`;
}

/**
 * A latency read as the heat map draws it (ADR 0058). The server bucketed every count; this only turns its columns
 * into the map's rows, and places each step's 95th percentile between the bounds of its bucket on a log scale.
 *
 * @param map - The read.
 * @returns The map's columns, rows, counts, and line.
 */
export function latencyHeat(map: LatencyMap): LatencyHeat {
  const bounds = map.boundsMs;
  const buckets = bounds.length + 1;
  const step = map.bucketSeconds * 1000;
  const columns = map.columns.map((column, index) => ({
    from: column.at,
    to: map.columns[index + 1]?.at ?? new Date(Date.parse(column.at) + step).toISOString(),
  }));
  // The slowest bucket on top, as durations climb a chart.
  const order = Array.from({ length: buckets }, (_, index) => buckets - 1 - index);
  const rows = order.map((bucket) => ({
    key: String(bucket),
    label: bucket === bounds.length ? `${boundWords(bounds.at(-1) ?? 0)}+` : boundWords(bounds[bucket] ?? 0),
  }));
  const counts = order.map((bucket) => map.columns.map((column) => column.counts[bucket] ?? null));
  const line = { label: "p95", rows: map.columns.map((column) => rowOf(column.p95Ms, bounds)) };

  return { columns, rows, counts, line };
}

/**
 * Where a duration falls on the map, as a row from 0 at the top, between the bounds of its bucket.
 *
 * @param milliseconds - The duration, or null.
 * @param bounds - The buckets' upper bounds.
 * @returns The row, a fraction between rows, or null for none.
 */
function rowOf(milliseconds: number | null, bounds: number[]): number | null {
  if (milliseconds === null || bounds.length === 0) {
    return null;
  }

  const bucket = bounds.findIndex((bound) => milliseconds <= bound);
  const at = bucket < 0 ? bounds.length : bucket;
  const top = bounds.length - at;
  const lower = at === 0 ? 0 : (bounds[at - 1] ?? 0);
  const upper = bounds[at];

  // Above the last bound the row has no top, so the line sits in its middle.
  if (upper === undefined) {
    return top;
  }

  const share =
    lower > 0
      ? Math.log(milliseconds / lower) / Math.log(upper / lower)
      : Math.min(1, Math.max(0, milliseconds / upper));

  return top + 0.5 - Math.min(1, Math.max(0, share));
}

/**
 * The band of durations picked rows cover.
 *
 * @param bounds - The buckets' upper bounds.
 * @param rows - The picked rows' keys, each a bucket's place.
 * @returns The lowest and highest duration in milliseconds; null without rows.
 */
export function bandOf(bounds: number[], rows: string[]): { low: number; high: number } | null {
  const places = rows.map(Number).filter((place) => Number.isInteger(place) && place >= 0 && place <= bounds.length);

  if (places.length === 0) {
    return null;
  }

  const lowest = Math.min(...places);
  const highest = Math.max(...places);

  return {
    low: lowest === 0 ? 0 : (bounds[lowest - 1] ?? 0),
    high: highest >= bounds.length ? noUpperBoundMs : (bounds[highest] ?? noUpperBoundMs),
  };
}

/**
 * A pick of the routes' heat map in words, for its chip.
 *
 * @param pick - The pick; no rows means every duration.
 * @param map - The read, for the bounds and the counts.
 * @returns For example `13:40–14:30 · 1–5 s · 1,284 requests`.
 */
export function pickWords(pick: CellPick, map: LatencyMap | null): string {
  const window = `${clockOf(pick.from)}–${clockOf(pick.to)}`;

  if (!map) {
    return window;
  }

  const band = bandOf(map.boundsMs, pick.rows);
  const from = Date.parse(pick.from);
  const to = Date.parse(pick.to);
  const buckets = pick.rows.length === 0 ? null : new Set(pick.rows.map(Number));
  const requests = map.columns
    .filter((column) => Date.parse(column.at) >= from && Date.parse(column.at) < to)
    .reduce(
      (sum, column) =>
        sum +
        column.counts.reduce(
          (cells, count, bucket) => cells + (buckets === null || buckets.has(bucket) ? count : 0),
          0,
        ),
      0,
    );
  const durations =
    band === null
      ? null
      : band.high >= noUpperBoundMs
        ? `over ${boundWords(band.low)}`
        : `${band.low === 0 ? "0" : boundWords(band.low)}–${boundWords(band.high)}`;

  return [window, durations, `${formatNumber(requests)} ${requests === 1 ? "request" : "requests"}`]
    .filter(Boolean)
    .join(" · ");
}
