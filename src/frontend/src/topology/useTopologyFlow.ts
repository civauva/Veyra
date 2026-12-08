import { useEffect, useState } from "react";

import { api } from "../api/client";
import type { TopologyFlow } from "../api/types";
import { useShell } from "../app/shellContext";
import { useViewMode } from "../ui/ViewToggle";

/** What {@link useTopologyFlow} gives a screen. */
export interface TopologyFlowState {
  /** The line opened, or null before its answer and while none is selected. */
  data: TopologyFlow | null;
  /** Why the read failed, or null. */
  error: string | null;
}

/**
 * A line of the map opened (ADR 0069), read for the shell's time range when one is selected; the Simple view asks the
 * server to leave out the slowest calls.
 *
 * @param edge - The line's ID, as the map answers it, or null when none is selected.
 * @param environment - The environment the map was read for; missing to follow the shell's, null for every one.
 * @returns The line and the latest error.
 */
export function useTopologyFlow(edge: string | null, environment?: string | null): TopologyFlowState {
  const { status, time } = useShell();
  const [mode] = useViewMode();
  const scope = environment === undefined ? status.environment : environment;
  const choice = time?.choice;
  const range = choice ? `${choice.preset ?? ""}#${choice.from ?? ""}#${choice.to ?? ""}` : "24h";
  const key = `${edge ?? ""}#${range}#${scope ?? ""}#${mode}`;
  const [answer, setAnswer] = useState<{ key: string; data: TopologyFlow } | null>(null);
  const [error, setError] = useState<{ key: string; text: string } | null>(null);

  useEffect(() => {
    if (!edge) {
      return undefined;
    }

    const controller = new AbortController();
    const now = Date.now();
    const window = time?.window() ?? {
      from: new Date(now - 86_400_000).toISOString(),
      to: new Date(now).toISOString(),
    };
    const params = new URLSearchParams({ edge, from: window.from, to: window.to });

    if (scope) {
      params.set("environment", scope);
    }

    if (mode === "simple") {
      params.set("view", "simple");
    }

    api.topologyFlow(params, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          setAnswer({ key, data });
          setError(null);
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          setError({ key, text: failure instanceof Error ? failure.message : String(failure) });
        }
      },
    );

    return () => controller.abort();
    // The window is read on each run; the line, the range, the environment, and the view say when to run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return {
    data: edge && answer?.key === key ? answer.data : null,
    error: edge && error?.key === key ? error.text : null,
  };
}
