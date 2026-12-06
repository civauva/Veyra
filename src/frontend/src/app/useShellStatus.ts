import { useState } from "react";

import { useHomeSnapshot } from "../home/useHomeSnapshot";
import type { ShellStatus } from "./shellContext";

/** Where the person's own choice is kept. */
const storageKey = "veyra.home.environment";

/**
 * Where the default worked out on the last visit is kept (VEY-171), so the next visit reads the right environment from
 * the start instead of reading all of them first and then again.
 */
const defaultKey = "veyra.home.defaultEnvironment";

/**
 * An environment kept in this browser: a name, null for all, or undefined when nothing is kept.
 *
 * @param key - Where it is kept.
 * @returns The environment, or undefined.
 */
function readKept(key: string): string | null | undefined {
  try {
    const saved = localStorage.getItem(key);

    if (saved === null) {
      return undefined;
    }

    const parsed = JSON.parse(saved) as { environment?: unknown };

    return typeof parsed.environment === "string" || parsed.environment === null ? parsed.environment : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Keeps an environment in this browser. It is a convenience, so storage that is blocked or full is ignored.
 *
 * @param key - Where to keep it.
 * @param environment - The environment, or null for all.
 */
function keep(key: string, environment: string | null): void {
  try {
    localStorage.setItem(key, JSON.stringify({ environment }));
  } catch {
    // Nothing to do: it holds until the page is reloaded.
  }
}

/**
 * The status every screen shares (VEY-23): the chosen environment and the home snapshot of it, which feeds the
 * environment pills, the master lights, the clock, and the weather behind the shell. The snapshot is fetched every
 * 15 seconds whichever screen is open.
 *
 * Until the person picks an environment, production is shown when it exists, otherwise all environments. The choice
 * is kept in this browser, and so is the default once worked out (VEY-171): screens wait until the environment is
 * settled, so they read once, for the right one, instead of reading all environments first and then again.
 *
 * @param enabled - Whether the person's teams open the Overview, whose snapshot this is (ADR 0047); without it nothing
 *   is asked, so the shell never makes a request the server would refuse. True when left out.
 * @returns The status, with a way to choose another environment.
 */
export function useShellStatus(enabled = true): ShellStatus {
  const [chosen, setChosen] = useState<string | null | undefined>(() => readKept(storageKey));
  const [fallback, setFallback] = useState<string | null | undefined>(() => readKept(defaultKey));

  const environment = chosen !== undefined ? chosen : (fallback ?? null);
  const { snapshot, error } = useHomeSnapshot(environment, enabled);

  // A snapshot lists every environment: production is the default when it exists, otherwise all of them. It is kept
  // for the next visit, and corrected when production has come or gone since.
  if (chosen === undefined && snapshot) {
    const found = snapshot.environments.some((item) => item.name === "production") ? "production" : null;

    if (found !== fallback) {
      setFallback(found);
      keep(defaultKey, found);
    }
  }

  return {
    snapshot,
    error,
    environment,
    // Without a choice or a kept default, the environment is known once the first snapshot or its error arrives.
    settled: !enabled || chosen !== undefined || fallback !== undefined || error !== null,
    choose(next: string | null) {
      setChosen(next);
      keep(storageKey, next);
    },
  };
}
