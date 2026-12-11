import { useCallback, useEffect, useState } from "react";

import { api, ApiError } from "../api/client";
import type { TopologyMapDocument, TopologyMapSummary } from "../api/types";
import { failureWords } from "./NewMapForm";

/** What {@link useTopologyMaps} gives a page. */
export interface TopologyMapsState {
  /** The maps the person may see, or null before they are read. */
  maps: TopologyMapSummary[] | null;
  /** Why they could not be read, or null. */
  failed: string | null;
}

/**
 * The topology maps the person may see (ADR 0078), read once when the page opens.
 *
 * @param enabled - Whether to read them: false for a person whose teams do not open the topology maps (ADR 0079), who
 * would only be refused.
 * @returns The maps, or null before the answer or when not read, and why the read failed.
 */
export function useTopologyMaps(enabled = true): TopologyMapsState {
  const [maps, setMaps] = useState<TopologyMapSummary[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    const abort = new AbortController();

    api.topologyMaps(abort.signal).then(setMaps, (cause: unknown) => {
      if (!abort.signal.aborted) {
        setFailed(cause instanceof Error ? cause.message : "The topology maps could not be read.");
      }
    });

    return () => abort.abort();
  }, [enabled]);

  return { maps, failed };
}

/**
 * Saves a topology map with the version it was read at (ADR 0078), for a page that moves its parts, such as the City.
 *
 * @returns A save that answers null once saved, or why it was refused in words: a map saved by someone else since it
 * was read says so.
 */
export function useSaveTopologyMap(): (map: TopologyMapDocument) => Promise<string | null> {
  return useCallback(async (map: TopologyMapDocument) => {
    try {
      await api.saveTopologyMap(map);

      return null;
    } catch (failure) {
      return failure instanceof ApiError && failure.status === 409
        ? "The map changed since you opened it. Cancel, then move it again."
        : failureWords(failure);
    }
  }, []);
}
