import { useEffect, useRef, useState } from "react";

import { api } from "../api/client";
import type { DataFlow } from "../api/types";

/** How often the flow is read again while it is shown: its rates are 10-second averages, so twice per average. */
export const flowRefreshMs = 5000;

/** What {@link useDataFlow} reads. */
export interface DataFlowOptions {
  /** Whether the flow is read again every 5 seconds; false keeps the last picture, as Pause does. */
  live: boolean;
}

/** What {@link useDataFlow} gives a screen. */
export interface DataFlowState {
  /** The latest picture, or null before the first answer. */
  data: DataFlow | null;
  /** Why the latest read failed, or null; the last picture stays while a refresh fails. */
  error: string | null;
}

/**
 * The data flow into Veyra (VEY-125 part 3), read when the screen opens and again every 5 seconds while it is live.
 * Resuming reads at once. The figures are counted since Veyra started, not over a window, so the shell's time range
 * and refresh do not apply.
 *
 * @param options - Whether it is live.
 * @returns The latest picture and the latest error.
 */
export function useDataFlow({ live }: DataFlowOptions): DataFlowState {
  const [data, setData] = useState<DataFlow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  // Whether a picture arrived, so a pause keeps it instead of reading once more; resuming reads at once.
  const loaded = useRef(false);

  useEffect(() => {
    if (!live) {
      return undefined;
    }

    const timer = window.setInterval(() => setTick((count) => count + 1), flowRefreshMs);

    return () => window.clearInterval(timer);
  }, [live]);

  useEffect(() => {
    if (!live && loaded.current) {
      return undefined;
    }

    const controller = new AbortController();

    api.dataFlow(controller.signal).then(
      (answer) => {
        if (!controller.signal.aborted) {
          loaded.current = true;
          setData(answer);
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
  }, [tick, live]);

  return { data, error };
}
