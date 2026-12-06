import { useCallback, useEffect, useState } from "react";

import { api, ApiError } from "../api/client";
import type { OverviewLayout, OverviewTile } from "../api/types";
import { useSession } from "../session/useSession";

/** Where the person's board is kept in this browser, followed by the person's id. */
const keptKey = "veyra.overview.layout";

/**
 * The board kept from the last visit, or null.
 *
 * @param key - Where it is kept.
 * @returns The board, or null when none is kept or it cannot be read.
 */
function readKept(key: string): OverviewLayout | null {
  try {
    const saved = localStorage.getItem(key);
    const parsed = saved === null ? null : (JSON.parse(saved) as Partial<OverviewLayout>);

    return parsed && Array.isArray(parsed.tiles) ? (parsed as OverviewLayout) : null;
  } catch {
    return null;
  }
}

/**
 * Keeps the board for the next visit. It is a convenience, so storage that is blocked or full is ignored.
 *
 * @param key - Where to keep it.
 * @param layout - The board.
 */
function keep(key: string, layout: OverviewLayout): void {
  try {
    localStorage.setItem(key, JSON.stringify(layout));
  } catch {
    // Nothing to do: the next visit reads it from the server.
  }
}

/** What {@link useOverviewLayout} returns. */
export interface OverviewLayoutState {
  /**
   * The layout as the server answered it, or as it was kept from the last visit until the server answers; null when
   * neither is there, and when it cannot be read.
   */
  layout: OverviewLayout | null;
  /**
   * Whether the board to draw is known (VEY-171): kept from the last visit, answered, or failed. Until then the Overview
   * draws no board, so it never shows one board and then another.
   */
  answered: boolean;
  /** Why the latest save or reset failed, in words; null when it did not. */
  error: string | null;
  /** Whether a save or reset is under way. */
  saving: boolean;
  /** Saves the person's own board; resolves true once saved. */
  save: (tiles: OverviewTile[]) => Promise<boolean>;
  /** Saves the board as everyone's default, for Admins; resolves true once saved. */
  saveDefault: (tiles: OverviewTile[]) => Promise<boolean>;
  /** Drops the person's own board, so they see the default again; resolves true once done. */
  reset: () => Promise<boolean>;
}

/**
 * The board of the person's Advanced Overview (ADR 0046), read from the server once the Advanced view is chosen, and
 * the ways to change it. It is kept in this browser for the person (VEY-171), so a later visit draws their board at
 * once while the server's copy is read; only a first visit waits for it, so no board is ever drawn and then swapped.
 *
 * @param enabled - Whether the Advanced view is chosen; Simple has Veyra's own board and reads no layout.
 * @returns The layout and what changes it.
 */
export function useOverviewLayout(enabled: boolean): OverviewLayoutState {
  const { state } = useSession();
  const key = `${keptKey}.${state.status === "signedIn" ? state.session.id : ""}`;
  const [layout, setLayout] = useState<OverviewLayout | null>(() => readKept(key));
  const [answered, setAnswered] = useState(layout !== null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const show = useCallback(
    (next: OverviewLayout) => {
      setLayout(next);
      setAnswered(true);
      keep(key, next);
    },
    [key],
  );

  const load = useCallback(
    (signal?: AbortSignal) => {
      api
        .overviewLayout(signal)
        .then(show)
        .catch((failure: unknown) => {
          if (failure instanceof DOMException && failure.name === "AbortError") {
            return;
          }

          // An unread layout leaves the kept or Veyra's board in place; the Overview itself still answers.
          setAnswered(true);
        });
    },
    [show],
  );

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const controller = new AbortController();
    load(controller.signal);

    return () => controller.abort();
  }, [enabled, load]);

  const run = useCallback(
    async (write: () => Promise<OverviewLayout | undefined>) => {
      setSaving(true);
      setError(null);

      try {
        const answer = await write();

        if (answer) {
          show(answer);
        } else {
          load();
        }

        return true;
      } catch (failure) {
        setError(failure instanceof ApiError ? failure.message : "The board could not be saved.");

        return false;
      } finally {
        setSaving(false);
      }
    },
    [load, show],
  );

  return {
    layout,
    answered: !enabled || answered,
    error,
    saving,
    save: (tiles) => run(() => api.saveOverviewLayout(tiles)),
    saveDefault: (tiles) => run(() => api.saveOverviewDefault(tiles)),
    reset: () => run(() => api.resetOverviewLayout()),
  };
}
