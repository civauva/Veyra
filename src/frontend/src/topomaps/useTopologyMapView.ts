import { useCallback, useEffect, useState } from "react";

import { api, ApiError } from "../api/client";
import type { TopologyMapView } from "../api/types";
import { useRefreshEvery, useShell } from "../app/shellContext";

/** How often the map is read again outside a shell. */
const ownRefresh = 30_000;

/** What {@link useTopologyMapView} gives the page. */
export interface TopologyMapViewState {
  /** The map with how it stands, or null before the first answer. */
  data: TopologyMapView | null;
  /** Why the latest read failed, or null. */
  error: string | null;
  /** The latest failure's HTTP status, such as 404 for a map that is gone, or null. */
  status: number | null;
  /**
   * How many answers have come so far, one more for every read, even of the same map: a page waiting for a read it
   * asked for knows it came.
   */
  reads: number;
  /** Reads the map again now, as after a save. */
  reload: () => void;
}

/**
 * A topology map with how it stands over the shell's range and environment (ADR 0078), read again on the shell's
 * refresh like every screen's data (ADR 0022). The map itself changes only when someone saves it; the read brings the
 * live part: linked blocks' health and figures, the calls on its lines, and what it does not draw.
 *
 * @param id - The map's ID, or null to read nothing, as before a map is chosen.
 * @returns The map, the latest error, and a way to read it again.
 */
export function useTopologyMapView(id: string | null): TopologyMapViewState {
  const { status: shell, time } = useShell();
  const refreshMs = useRefreshEvery(ownRefresh);
  const [tick, setTick] = useState(0);
  const environment = shell.environment;
  const choice = time?.choice;
  const range = choice ? `${choice.preset ?? ""}#${choice.from ?? ""}#${choice.to ?? ""}` : "24h";
  const key = `${id}#${range}#${environment ?? ""}`;
  const [answer, setAnswer] = useState<{ key: string; data: TopologyMapView; count: number } | null>(null);
  const [failure, setFailure] = useState<{ message: string; status: number | null } | null>(null);

  useEffect(() => {
    if (refreshMs === null) {
      return undefined;
    }

    const timer = window.setInterval(() => setTick((count) => count + 1), refreshMs);

    return () => window.clearInterval(timer);
  }, [refreshMs]);

  useEffect(() => {
    if (id === null) {
      return undefined;
    }

    const controller = new AbortController();
    const now = Date.now();
    const span = time?.window() ?? {
      from: new Date(now - 86_400_000).toISOString(),
      to: new Date(now).toISOString(),
    };
    const params = new URLSearchParams({ from: span.from, to: span.to });

    if (environment) {
      params.set("environment", environment);
    }

    api.topologyMap(id, params, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          setAnswer((before) => ({ key, data, count: (before?.count ?? 0) + 1 }));
          setFailure(null);
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setFailure({
            message: error instanceof Error ? error.message : String(error),
            status: error instanceof ApiError ? error.status : null,
          });
        }
      },
    );

    return () => controller.abort();
    // The window is read on each run; the map, the range, the environment, and the tick say when to run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick]);

  const reload = useCallback(() => setTick((count) => count + 1), []);

  return {
    data: answer?.key === key ? answer.data : null,
    error: failure?.message ?? null,
    status: failure?.status ?? null,
    reads: answer?.count ?? 0,
    reload,
  };
}
