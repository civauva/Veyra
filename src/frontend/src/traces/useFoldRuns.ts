import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "../api/client";
import type { TraceSpan } from "../api/types";

/** How many runs of a folded row are read at a time. */
export const runsPage = 50;

/** The runs read for one folded row, and whether it is open. */
export interface FoldRuns {
  /** Whether the row shows its runs. */
  open: boolean;
  /** The order the runs were asked in. */
  order: "start" | "slowest";
  /** The runs read so far, in that order. */
  runs: TraceSpan[];
  /** How many runs the row stands for; null until the first page arrives. */
  total: number | null;
  /** Whether a page is being read. */
  loading: boolean;
  /** Why the latest page could not be read, or null. */
  error: string | null;
}

/** What {@link useFoldRuns} returns. */
export interface FoldRunsState {
  /** The folded rows that were opened, by the row's span ID. */
  folds: Record<string, FoldRuns>;
  /**
   * Opens a folded row and reads its first page of runs in the order asked, unless they are already read in it.
   *
   * @returns The runs of the page read, or those already read, for a caller that picks one of them.
   */
  open: (spanId: string, order?: "start" | "slowest") => Promise<TraceSpan[]>;
  /** Hides a folded row's runs again; the runs read are kept. */
  close: (spanId: string) => void;
  /** Reads the next page of an open row's runs. */
  more: (spanId: string) => Promise<void>;
  /** A run read for any folded row, or null. */
  find: (spanId: string | null) => TraceSpan | null;
}

/**
 * The runs of a trace's folded rows (VEY-166), read a page at a time when a row is opened, so a trace whose loop ran a
 * query thousands of times is one short answer until someone asks to see the runs.
 *
 * @param traceId - The trace.
 * @param at - When the trace is known to have happened, or null.
 * @returns The runs read and the ways to read more.
 */
export function useFoldRuns(traceId: string, at: string | null): FoldRunsState {
  const [folds, setFolds] = useState<Record<string, FoldRuns>>({});
  // The latest folds, for the callbacks, which must not change on every page.
  const latest = useRef(folds);

  useEffect(() => {
    latest.current = folds;
  }, [folds]);

  const read = useCallback(
    async (spanId: string, order: "start" | "slowest", offset: number): Promise<TraceSpan[]> => {
      setFolds((current) => ({
        ...current,
        [spanId]: {
          open: true,
          order,
          runs: offset === 0 ? [] : (current[spanId]?.runs ?? []),
          total: offset === 0 ? null : (current[spanId]?.total ?? null),
          loading: true,
          error: null,
        },
      }));

      try {
        const page = await api.traceRuns(traceId, spanId, { at, order, offset, limit: runsPage });

        setFolds((current) => ({
          ...current,
          [spanId]: {
            open: current[spanId]?.open ?? true,
            order,
            runs: [...(offset === 0 ? [] : (current[spanId]?.runs ?? [])), ...page.runs],
            total: page.total,
            loading: false,
            error: null,
          },
        }));

        return page.runs;
      } catch (error) {
        setFolds((current) => ({
          ...current,
          [spanId]: {
            ...(current[spanId] ?? { open: true, order, runs: [], total: null }),
            loading: false,
            error: error instanceof Error ? error.message : String(error),
          },
        }));

        return [];
      }
    },
    [traceId, at],
  );

  const open = useCallback(
    async (spanId: string, order: "start" | "slowest" = "start") => {
      const known = latest.current[spanId];

      if (known && known.order === order && known.runs.length > 0) {
        setFolds((current) => ({ ...current, [spanId]: { ...known, open: true } }));

        return known.runs;
      }

      return read(spanId, order, 0);
    },
    [read],
  );

  const close = useCallback((spanId: string) => {
    setFolds((current) => {
      const known = current[spanId];

      return known ? { ...current, [spanId]: { ...known, open: false } } : current;
    });
  }, []);

  const more = useCallback(
    async (spanId: string) => {
      const known = latest.current[spanId];

      if (known && !known.loading) {
        await read(spanId, known.order, known.runs.length);
      }
    },
    [read],
  );

  const find = useCallback(
    (spanId: string | null) => {
      if (spanId === null) {
        return null;
      }

      for (const fold of Object.values(folds)) {
        const run = fold.runs.find((candidate) => candidate.spanId === spanId);

        if (run) {
          return run;
        }
      }

      return null;
    },
    [folds],
  );

  return { folds, open, close, more, find };
}
