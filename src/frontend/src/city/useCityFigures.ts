import { api } from "../api/client";
import type { Overview } from "../api/types";
import { useShell } from "../app/shellContext";
import { useMetricData } from "../metrics/useMetricData";

/** The window outside a shell: the last hour. */
function ownWindow(): { from: string; to: string } {
  const now = Date.now();

  return { from: new Date(now - 3_600_000).toISOString(), to: new Date(now).toISOString() };
}

/**
 * The city's figures: the Overview's own (ADR 0023) for the shell's range and environment, read on its own with only
 * the parts the figures need, so the city's header says what the Overview says.
 *
 * @returns The Overview with its figures and activity, or null while it is read.
 */
export function useCityFigures(): Overview | null {
  const { status, time } = useShell();
  const environment = status.environment;
  const key = JSON.stringify({ choice: time?.choice ?? null, environment });
  const { data } = useMetricData(`city-figures-${key}`, (signal) =>
    api.overview(time ? time.window() : ownWindow(), environment, signal, undefined, ["figures", "activity"]),
  );

  return data;
}
