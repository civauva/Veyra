import { useCallback, useEffect, useState } from "react";

import { api } from "../api/client";
import type { Topology } from "../api/types";
import { useRefreshEvery, useShell } from "../app/shellContext";

/** How often the map is read again outside a shell. */
const ownRefresh = 30_000;

/** The window outside a shell: the last 24 hours. */
function ownWindow(): { from: string; to: string } {
  const now = Date.now();

  return { from: new Date(now - 86_400_000).toISOString(), to: new Date(now).toISOString() };
}

/** What {@link useTopology} reads. */
export interface TopologyOptions {
  /** A block's node ID, for its two hops each way and its blast radius; null or missing for the whole map. */
  focus?: string | null;
  /**
   * The environment to read, as a block's screen names it; missing to follow the shell's environment, and null for
   * every environment.
   */
  environment?: string | null;
  /** Whether to read at all; false reads nothing and answers nothing, as when no block is selected. True by default. */
  enabled?: boolean;
  /** A block's node ID, for the way of its alert from an entry block (ADR 0052); null or missing for none. */
  path?: string | null;
}

/** What {@link useTopology} gives a screen. */
export interface TopologyState {
  /** The map, or null before the first answer and while it is not read. */
  data: Topology | null;
  /** Why the latest read failed, or null. */
  error: string | null;
  /** Reads the map again now, as after a save in edit mode. */
  reload: () => void;
}

/**
 * The topology map of the shell's time range and environment (ADR 0043), read again on the shell's refresh, as every
 * screen's data is (ADR 0022). The server finds the blocks and their dependencies and lays out the columns.
 *
 * @param options - The focus, the environment when a screen names its own, and whether to read.
 * @returns The map and the latest error.
 */
export function useTopology(options: TopologyOptions = {}): TopologyState {
  const { status, time } = useShell();
  const refreshMs = useRefreshEvery(ownRefresh);
  const [tick, setTick] = useState(0);
  const focus = options.focus ?? null;
  const path = options.path ?? null;
  const environment = options.environment === undefined ? status.environment : options.environment;
  const enabled = options.enabled ?? true;
  const choice = time?.choice;
  const range = choice ? `${choice.preset ?? ""}#${choice.from ?? ""}#${choice.to ?? ""}` : "24h";
  const key = `${range}#${environment ?? ""}#${focus ?? ""}#${path ?? ""}`;
  const [answer, setAnswer] = useState<{ key: string; data: Topology } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (refreshMs === null || !enabled) {
      return undefined;
    }

    const timer = window.setInterval(() => setTick((count) => count + 1), refreshMs);

    return () => window.clearInterval(timer);
  }, [refreshMs, enabled]);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    const controller = new AbortController();
    const window = time?.window() ?? ownWindow();
    const params = new URLSearchParams({ from: window.from, to: window.to });

    if (environment) {
      params.set("environment", environment);
    }

    if (focus) {
      params.set("focus", focus);
    }

    if (path) {
      params.set("path", path);
    }

    api.topology(params, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          setAnswer({ key, data });
          setError(null);
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(failure instanceof Error ? failure.message : String(failure));
        }
      },
    );

    return () => controller.abort();
    // The window is read on each run; the range, the environment, the focus, and the tick say when to run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, tick]);

  const reload = useCallback(() => setTick((count) => count + 1), []);

  return { data: enabled && answer?.key === key ? answer.data : null, error: enabled ? error : null, reload };
}
