import { useCallback, useSyncExternalStore } from "react";

import type { GroupBy } from "./topologyLayout";

/** Where the choice is kept in this browser. */
const key = "veyra.topology.groupBy";

/** The groupings there are, the first the default. */
const groupings: GroupBy[] = ["system", "host", "environment"];

/** Who listens for a change in this tab. */
const listeners = new Set<() => void>();

/** The choice as kept, or the default; storage that cannot be read gives the default. */
function read(): GroupBy {
  try {
    const kept = localStorage.getItem(key);

    return groupings.find((one) => one === kept) ?? "system";
  } catch {
    return "system";
  }
}

function subscribe(changed: () => void): () => void {
  listeners.add(changed);
  window.addEventListener("storage", changed);

  return () => {
    listeners.delete(changed);
    window.removeEventListener("storage", changed);
  };
}

/**
 * How the dependency map frames its blocks and the city lays out its districts: by system, host, or environment. The
 * map and the city share one choice (ADR 0052), kept in this browser for the person, as the view is.
 *
 * @returns The grouping, and a function that changes it for both.
 */
export function useGroupBy(): [GroupBy, (next: GroupBy) => void] {
  const groupBy = useSyncExternalStore(subscribe, read, () => "system" as GroupBy);
  const set = useCallback((next: GroupBy) => {
    try {
      localStorage.setItem(key, next);
    } catch {
      // A browser that keeps nothing still switches for this page.
    }

    listeners.forEach((changed) => changed());
  }, []);

  return [groupBy, set];
}
