import { useEffect, useState } from "react";

import { api } from "../api/client";
import type { LogSuggestion } from "../api/types";
import type { QueryCompletion } from "./queryCompletion";

/** How long the bar waits after the last key before it asks for suggestions. */
export const suggestionDelayMilliseconds = 120;

/** Where suggestions are read: the range and the environment the query runs in. */
export interface SuggestionScope {
  /** The start of the range, as an ISO instant. */
  from: string;
  /** Its end. */
  to: string;
  /** The environment chosen in the top bar; null for all. */
  environment: string | null;
}

/** The suggestions of one completion, remembered with what they answer. */
interface Answer {
  key: string;
  items: LogSuggestion[];
}

/**
 * The names or values the query bar offers where the caret stands (ADR 0060), from the property catalog through
 * `GET /api/v1/logs/suggestions`: names most lines first, a property's values the most recently seen first. It asks
 * a moment after the last key, and only for what is being completed; the server keeps them to the person's scope.
 *
 * @param completion - What is being completed; null when nothing is.
 * @param scope - The range and environment the query runs in.
 * @returns The suggestions; empty while they are read, when nothing is completed, or when the read failed.
 */
export function useQuerySuggestions(completion: QueryCompletion | null, scope: SuggestionScope): LogSuggestion[] {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const property = completion?.kind === "value" ? completion.property : null;
  const key = completion
    ? JSON.stringify([property, completion.prefix, scope.from, scope.to, scope.environment])
    : null;

  useEffect(() => {
    if (key === null) {
      return undefined;
    }

    const [name, prefix, from, to, environment] = JSON.parse(key) as [string | null, string, string, string, string];
    const params = new URLSearchParams({ from, to, prefix });

    if (name !== null) {
      params.set("property", name);
    }

    if (environment) {
      params.append("environment", environment);
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api.logSuggestions(params, controller.signal).then(
        (suggestions) => {
          if (!controller.signal.aborted) {
            setAnswer({ key, items: suggestions.items });
          }
        },
        () => {
          if (!controller.signal.aborted) {
            setAnswer({ key, items: [] });
          }
        },
      );
    }, suggestionDelayMilliseconds);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key]);

  return key !== null && answer?.key === key ? answer.items : [];
}
