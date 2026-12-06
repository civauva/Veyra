import { useEffect, useState } from "react";

import { api } from "../api/client";
import type { ThingCounts } from "../api/types";

/** What {@link useThingCounts} gives. */
export interface ThingCountsRead {
  /** The counts; null until read. */
  counts: ThingCounts | null;
  /** Why they could not be read; null when they could. */
  error: string | null;
}

/**
 * How many things of each kind the person sees in an environment (ADR 0058), for the menu's Inventory and its page.
 *
 * @param environment - The chosen environment; null for all.
 * @returns The counts, read again when the environment changes.
 */
export function useThingCounts(environment: string | null): ThingCountsRead {
  const [read, setRead] = useState<ThingCountsRead>({ counts: null, error: null });

  useEffect(() => {
    const abort = new AbortController();

    api
      .thingCounts(environment, abort.signal)
      .then((counts) => setRead({ counts, error: null }))
      .catch((reason: unknown) => {
        if (!abort.signal.aborted) {
          setRead({ counts: null, error: reason instanceof Error ? reason.message : "The counts could not be read." });
        }
      });

    return () => abort.abort();
  }, [environment]);

  return read;
}

/**
 * All the things counted, for the Inventory's "All" link.
 *
 * @param counts - The counts.
 * @returns Their sum, leaving out kinds the person may not view.
 */
export function countAll(counts: ThingCounts): number {
  return Object.values(counts).reduce<number>((sum, count) => sum + (count ?? 0), 0);
}
