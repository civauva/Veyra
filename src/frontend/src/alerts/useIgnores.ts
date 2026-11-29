import { useCallback, useEffect, useState } from "react";

import { ApiError, api } from "../api/client";
import type { AlertIgnore, AlertRule, BlockKind } from "../api/types";
import { announceAlertsChanged, useAlertsChanged } from "./alertsChanged";

/** Which ignores to read: those of one rule, or of one target. */
export interface IgnoreFilter {
  /** Only the ignores of this rule. */
  rule?: AlertRule;
  /** Only the ignores of this kind of block; goes with `name`. */
  kind?: BlockKind;
  /** Only the ignores of this block. */
  name?: string;
}

/** What {@link useIgnores} returns. */
export interface IgnoresState {
  /** The ignores that hold, the newest first; null before they arrive. */
  ignores: AlertIgnore[] | null;
  /** Why the latest request failed, or null when it worked. */
  error: string | null;
  /**
   * Undoes an ignore and tells every screen, so the next rule run judges its lines again.
   *
   * @param id - The ignore's ID.
   */
  stop(id: string): Promise<void>;
}

/**
 * Reads the ignores of one rule or one target (ADR 0031), again whenever someone ignores an alert or undoes an ignore.
 *
 * @param filter - The rule, or the target, the ignores are of.
 * @returns The ignores, the latest error, and a way to undo one.
 */
export function useIgnores(filter: IgnoreFilter): IgnoresState {
  const key = JSON.stringify(filter);
  const [state, setState] = useState<{ key: string; ignores: AlertIgnore[] | null; error: string | null }>({
    key,
    ignores: null,
    error: null,
  });
  const [asked, setAsked] = useState(0);

  if (state.key !== key) {
    setState({ key, ignores: null, error: null });
  }

  useAlertsChanged(() => setAsked((times) => times + 1));

  useEffect(() => {
    const controller = new AbortController();

    api
      .alertIgnores(JSON.parse(key) as IgnoreFilter, controller.signal)
      .then((ignores) => setState({ key, ignores, error: null }))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }

        const message = error instanceof ApiError ? error.message : "Veyra could not be reached.";
        setState((previous) => ({ ...previous, error: message }));
      });

    return () => controller.abort();
  }, [key, asked]);

  const stop = useCallback(async (id: string) => {
    try {
      await api.stopIgnoring(id);
      announceAlertsChanged();
    } catch (error) {
      const message = error instanceof ApiError ? error.message : "Veyra could not be reached.";
      setState((previous) => ({ ...previous, error: message }));
    }
  }, []);

  return { ignores: state.key === key ? state.ignores : null, error: state.error, stop };
}
