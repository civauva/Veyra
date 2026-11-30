import { useCallback, useEffect, useState } from "react";

import { api, ApiError } from "../api/client";
import type { OverviewLayout, OverviewTile } from "../api/types";

/** What {@link useOverviewLayout} returns. */
export interface OverviewLayoutState {
  /** The layout as the server answered it; null until it arrives, and when it cannot be read. */
  layout: OverviewLayout | null;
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
 * the ways to change it. The board shows Veyra's own until it arrives, so the Overview never waits on its arrangement.
 *
 * @param enabled - Whether the Advanced view is chosen; Simple has Veyra's own board and reads no layout.
 * @returns The layout and what changes it.
 */
export function useOverviewLayout(enabled: boolean): OverviewLayoutState {
  const [layout, setLayout] = useState<OverviewLayout | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback((signal?: AbortSignal) => {
    api
      .overviewLayout(signal)
      .then(setLayout)
      .catch(() => {
        // An unread layout leaves Veyra's board in place; the Overview itself still answers.
      });
  }, []);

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
          setLayout(answer);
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
    [load],
  );

  return {
    layout,
    error,
    saving,
    save: (tiles) => run(() => api.saveOverviewLayout(tiles)),
    saveDefault: (tiles) => run(() => api.saveOverviewDefault(tiles)),
    reset: () => run(() => api.resetOverviewLayout()),
  };
}
