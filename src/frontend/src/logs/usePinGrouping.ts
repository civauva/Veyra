import { useState } from "react";

import { api } from "../api/client";

/** What pinning did, to say beside the button. */
export type PinState = "pinning" | "pinned" | "already" | "full" | "failed";

/** What {@link usePinGrouping} gives the screen. */
export interface PinGrouping {
  /** What the last pin did; null before the first. */
  state: PinState | null;
  /** Pins the grouping, unless the board holds it already or is full. */
  pin(): Promise<void>;
}

/**
 * Pins a grouping of log lines to the person's Overview as a tile (ADR 0046, ADR 0060 section 8) that reads it with
 * the board's range. The tile keeps the query; the board holds it once per query, and a full board is left as it is.
 *
 * @param query - The query with its stage.
 * @returns The state and the pin.
 */
export function usePinGrouping(query: string): PinGrouping {
  const [state, setState] = useState<PinState | null>(null);

  async function pin() {
    setState("pinning");

    try {
      const layout = await api.overviewLayout();

      if (layout.tiles.some((tile) => tile.tile === "logGroups" && tile.query === query)) {
        setState("already");

        return;
      }

      if (layout.tiles.length >= layout.most) {
        setState("full");

        return;
      }

      await api.saveOverviewLayout([...layout.tiles, { tile: "logGroups", size: "medium", query }]);
      setState("pinned");
    } catch {
      setState("failed");
    }
  }

  return { state, pin };
}
