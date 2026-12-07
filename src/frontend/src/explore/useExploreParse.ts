import { useEffect, useState } from "react";

import { api, ApiError } from "../api/client";
import type { ExploreParse, ExploreSignal, ExploreSignalUse, LogQueryStage, LogQueryTerm } from "../api/types";
import type { QueryProblem } from "../logs/useLogQueryTerms";

/** What {@link useExploreParse} gives Explore. */
export interface ExploreQuery {
  /** The terms of the query, where the server located them; empty for an empty query or one that did not parse. */
  terms: LogQueryTerm[];
  /** How each signal reads the query; every signal usable for an empty query, null while it is read. */
  signals: Record<ExploreSignal, ExploreSignalUse> | null;
  /** Why the query did not parse; null when it did, or while it is read. */
  problem: QueryProblem | null;
  /** Whether every term is ANDed plainly (ADR 0060), so the chips can show and edit it; true while it is read. */
  plain: boolean;
  /** What the query counts after its `|`, for the Logs tab's groups (ADR 0060 section 8); null without one. */
  stage: LogQueryStage | null;
}

/** Every signal reads an empty query. */
const everySignal: Record<ExploreSignal, ExploreSignalUse> = {
  logs: { usable: true, refusals: [] },
  traces: { usable: true, refusals: [] },
  metrics: { usable: true, refusals: [] },
};

/** The answer for one query, remembered with the query it answers. */
interface Answer extends ExploreQuery {
  /** The query the answer is for. */
  query: string;
}

/**
 * The problem of a refused parse: the server's detail, and the position it names in the problem's extensions.
 *
 * @param failure - What the parse threw.
 * @returns What to show, and where the server stopped.
 */
export function problemOf(failure: unknown): QueryProblem {
  if (failure instanceof ApiError && typeof failure.body === "object" && failure.body !== null) {
    const body = failure.body as { detail?: unknown; title?: unknown; position?: unknown };
    const message = typeof body.detail === "string" ? body.detail : typeof body.title === "string" ? body.title : null;

    return {
      message: message ?? failure.message,
      position: typeof body.position === "number" ? body.position : null,
    };
  }

  return { message: failure instanceof Error ? failure.message : String(failure), position: null };
}

/**
 * Explore's query as the server parses it for every signal (ADR 0058): its terms, for the chips, and for each signal
 * whether it can use them and why not, for the tabs. The browser never interprets the query itself.
 *
 * @param query - The query that runs, from the address.
 * @returns Its terms and signals, or why it did not parse.
 */
export function useExploreParse(query: string): ExploreQuery {
  const text = query.trim();
  const [answer, setAnswer] = useState<Answer | null>(null);

  useEffect(() => {
    if (!text) {
      return undefined;
    }

    const controller = new AbortController();

    api.parseExplore(text, controller.signal).then(
      (parsed: ExploreParse) => {
        if (!controller.signal.aborted) {
          setAnswer({
            query: text,
            terms: parsed.terms,
            signals: parsed.signals,
            problem: null,
            plain: parsed.plain ?? true,
            stage: parsed.stage ?? null,
          });
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          setAnswer({ query: text, terms: [], signals: null, problem: problemOf(failure), plain: true, stage: null });
        }
      },
    );

    return () => controller.abort();
  }, [text]);

  if (!text) {
    return { terms: [], signals: everySignal, problem: null, plain: true, stage: null };
  }

  if (answer?.query !== text) {
    return { terms: [], signals: null, problem: null, plain: true, stage: null };
  }

  return {
    terms: answer.terms,
    signals: answer.signals,
    problem: answer.problem,
    plain: answer.plain,
    stage: answer.stage,
  };
}
