import { useEffect, useState } from "react";

import { api } from "../api/client";
import type { BlockHealth } from "../api/types";

/**
 * The health of each pinned thing, for its dot in the menu (ADR 0058). Read again when the pins change, and when the
 * open alerts do, which the shell's live snapshot tells through the key.
 *
 * @param pins - The pinned things' ids.
 * @param key - Changes when the open alerts change.
 * @returns Each thing's health by id; empty until read, and when the read fails, so the menu still lists the pins.
 */
export function usePinStates(pins: string[], key: string): Map<string, BlockHealth> {
  const [states, setStates] = useState(new Map<string, BlockHealth>());
  const ids = pins.join("\n");

  useEffect(() => {
    // With no pins there is nothing to read; states left from earlier pins are only looked up by id, so they stay
    // unseen.
    if (!ids) {
      return;
    }

    const abort = new AbortController();

    api
      .thingStates(ids.split("\n"), abort.signal)
      .then((read) => setStates(new Map(read.map((state) => [state.id, state.health]))))
      .catch(() => {
        // A dot is a hint: without it the pins still open their things.
      });

    return () => abort.abort();
  }, [ids, key]);

  return states;
}
