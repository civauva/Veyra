import { useEffect, useState } from "react";

import { api } from "../api/client";
import type { ExploreCount, ExploreSignal } from "../api/types";

/** A tab's count: the count, still counting, or none, as for Metrics or a tab that cannot read the query. */
export type TabCount = ExploreCount | "counting" | null;

/** What the counts read for one query asks: the window, the environment, and the view. */
export interface CountRequest {
  /** The query. */
  query: string;
  /** The start of the window, as ISO. */
  from: string;
  /** The end of the window, as ISO. */
  to: string;
  /** The environment of the top bar, or null for all. */
  environment: string | null;
  /** Whether the Simple view asks, which leaves out the agent's own log lines (ADR 0032). */
  simple: boolean;
}

/** The counts read, for which request, and for which request without its window. */
interface Answers {
  key: string;
  identity: string;
  counts: Partial<Record<ExploreSignal, TabCount>>;
}

/**
 * The counts that still hold for a request: those of the same request, or of the same one in an earlier window.
 *
 * @param answers - The counts read.
 * @param key - The request.
 * @param identity - The request without its window.
 * @returns The counts.
 */
function kept(answers: Answers, key: string, identity: string): Partial<Record<ExploreSignal, TabCount>> {
  return answers.key === key || answers.identity === identity ? answers.counts : {};
}

/** The signals Explore counts; Metrics has no count. */
type Counted = Exclude<ExploreSignal, "metrics">;

/**
 * The parameters of a tab's count read, the same as its list's.
 *
 * @param request - The query, the window, the environment, and the view.
 * @param signal - The tab.
 * @returns The parameters.
 */
export function countParams(request: CountRequest, signal: Counted): URLSearchParams {
  const params = new URLSearchParams({ from: request.from, to: request.to });

  if (request.query.trim()) {
    params.set("q", request.query.trim());
  }

  if (request.environment) {
    params.set("environment", request.environment);
  }

  if (signal === "logs" && request.simple) {
    params.set("simple", "true");
  }

  return params;
}

/**
 * The counts of Explore's tabs that are not open (ADR 0058). The open tab's count is the total its own list reads,
 * which the tab gives; the others are read after it, so the open tab loads first. A tab that cannot read the query, or
 * that the person may not open, is not counted. When only the window moved, as on a refresh of a range that ends now,
 * the last counts stay until the new ones arrive.
 *
 * @param request - The query, the window, the environment, and the view; null while the window is not known.
 * @param open - The open tab.
 * @param counted - The tabs to count: those the person may open and that can read the query.
 * @param ready - Whether the open tab has loaded, so the others may be read now.
 * @returns Each tab's count; the open tab's is left to the tab.
 */
export function useExploreCounts(
  request: CountRequest | null,
  open: ExploreSignal,
  counted: readonly ExploreSignal[],
  ready: boolean,
): Partial<Record<ExploreSignal, TabCount>> {
  const key = request ? JSON.stringify(request) : "";
  // The request without its window: the same query, environment, and view.
  const identity = request ? JSON.stringify({ ...request, from: null, to: null }) : "";
  const wanted = counted.filter((signal): signal is Counted => signal !== open && signal !== "metrics").join(",");
  const [answers, setAnswers] = useState<Answers>({ key: "", identity: "", counts: {} });

  useEffect(() => {
    if (!request || !ready || wanted === "") {
      return undefined;
    }

    const controller = new AbortController();
    const signals = wanted.split(",") as Counted[];

    for (const signal of signals) {
      const read = signal === "logs" ? api.countLogs : api.countTraces;

      read(countParams(request, signal), controller.signal).then(
        (count) => {
          if (!controller.signal.aborted) {
            setAnswers((current) => ({
              key,
              identity,
              counts: { ...kept(current, key, identity), [signal]: count },
            }));
          }
        },
        () => {
          if (!controller.signal.aborted) {
            setAnswers((current) => ({
              key,
              identity,
              counts: { ...kept(current, key, identity), [signal]: null },
            }));
          }
        },
      );
    }

    return () => controller.abort();
    // The request is read through its key, so an equal request made again does not count again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, wanted]);

  const counts: Partial<Record<ExploreSignal, TabCount>> = {};

  const shown = kept(answers, key, identity);

  for (const signal of wanted === "" ? [] : (wanted.split(",") as Counted[])) {
    counts[signal] = signal in shown ? (shown[signal] ?? null) : "counting";
  }

  return counts;
}
