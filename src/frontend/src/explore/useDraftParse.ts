import { useEffect, useState } from "react";

import { api } from "../api/client";
import type { LogQueryTerm } from "../api/types";
import type { QueryProblem } from "../logs/useLogQueryTerms";
import { problemOf } from "./useExploreParse";

/** How long the bar waits after the last key before it asks the server to parse what is typed. */
export const draftParseDelayMilliseconds = 200;

/** A draft as the server parsed it. */
export interface DraftParse {
  /** The text it parsed. */
  text: string;
  /** Its terms; empty when it did not parse. */
  terms: LogQueryTerm[];
  /** Why it did not parse; null when it did. */
  problem: QueryProblem | null;
}

/**
 * The query being typed, parsed by the server a moment after the last key (ADR 0060), so the bar colours its terms and
 * underlines where it stops before it runs. The query that runs is parsed by Explore itself: while the draft is that
 * query, its parse is given and nothing is asked. The last answer stays until the next arrives, so the colours do not
 * flicker while typing.
 *
 * @param draft - What is typed.
 * @param running - The query that runs, with its parse.
 * @returns The newest parse the draft starts with, of itself or of the running query; else its last; null before any.
 */
export function useDraftParse(draft: string, running: DraftParse): DraftParse | null {
  const [answer, setAnswer] = useState<DraftParse | null>(null);
  const typed = draft !== running.text && draft.trim() !== "";

  useEffect(() => {
    if (!typed) {
      return undefined;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api.parseExplore(draft, controller.signal).then(
        (parsed) => {
          if (!controller.signal.aborted) {
            setAnswer({ text: draft, terms: parsed.terms, problem: null });
          }
        },
        (failure: unknown) => {
          if (!controller.signal.aborted) {
            setAnswer({ text: draft, terms: [], problem: problemOf(failure) });
          }
        },
      );
    }, draftParseDelayMilliseconds);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [draft, typed]);

  if (!typed) {
    return running;
  }

  // Until the typed text is read, the newest parse it still starts with colours what it can, such as the query that
  // runs while words are added after it.
  return [answer, running].find((parse) => parse !== null && draft.startsWith(parse.text)) ?? answer;
}
