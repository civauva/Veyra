import { useCallback, useEffect, useState } from "react";

import { api } from "../api/client";
import type { City, CityGroup } from "../api/types";
import { useShell, type ShellContext } from "../app/shellContext";
import { useViewMode } from "../ui/ViewToggle";

/** How often the city is read again outside a shell. */
const ownRefresh = 30_000;

/** What {@link useCity} reads. */
export interface CityOptions {
  /** The districts: by system, host, or environment; the server's default, by system, when left out. */
  group?: CityGroup;
  /** A block's node ID, for its blast radius and suspects; null or missing for none. */
  focus?: string | null;
  /** A block's node ID, for the way of its alert from the users; null or missing for none. */
  path?: string | null;
  /** Whether to read at all; true by default. */
  enabled?: boolean;
}

/** What {@link useCity} gives a screen. */
export interface CityState {
  /**
   * The city, or null before the first answer. While a new grouping, focus, or path is read, the last city stays, so
   * the drawing does not blink.
   */
  data: City | null;
  /** Whether the city shown was read for another grouping, focus, path, range, or environment. */
  stale: boolean;
  /** Why the latest read failed, or null. */
  error: string | null;
  /** Reads the city again now, as after a save in edit mode. */
  reload: () => void;
}

/**
 * The city of the shell's time range and environment (ADR 0052): the topology's one model laid out in districts, lots,
 * and streets by the server, in the person's view, read again on the shell's refresh as every screen's data is
 * (ADR 0022). The look draws it; nothing is worked out here.
 *
 * @param options - The grouping, a focus, a path, and whether to read.
 * @param shell - The environment and the time of a shell that draws the city outside its screens, as the City look's
 * skyline band does; a screen inside the shell leaves it out.
 * @returns The city and the latest error.
 */
export function useCity(options: CityOptions = {}, shell?: Pick<ShellContext, "status" | "time">): CityState {
  const inside = useShell();
  const { status, time } = shell ?? inside;
  const [view] = useViewMode();
  const refreshMs = time ? time.refreshMs : ownRefresh;
  const [tick, setTick] = useState(0);
  const enabled = options.enabled ?? true;
  const choice = time?.choice;
  const range = choice ? `${choice.preset ?? ""}#${choice.from ?? ""}#${choice.to ?? ""}` : "1h";
  const key = [range, status.environment, options.group, options.focus, options.path, view].join("#");
  const [answer, setAnswer] = useState<{ key: string; data: City } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (refreshMs === null || !enabled) {
      return undefined;
    }

    const timer = window.setInterval(() => setTick((count) => count + 1), refreshMs);

    return () => window.clearInterval(timer);
  }, [refreshMs, enabled]);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    const controller = new AbortController();
    const params = new URLSearchParams({ view });
    const window = time?.window();

    if (window) {
      params.set("from", window.from);
      params.set("to", window.to);
    }

    for (const [name, value] of [
      ["environment", status.environment],
      ["group", options.group],
      ["focus", options.focus],
      ["path", options.path],
    ] as const) {
      if (value) {
        params.set(name, value);
      }
    }

    api.city(params, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          setAnswer({ key, data });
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
    // The window is read on each run; the key and the tick say when to run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, tick]);

  const reload = useCallback(() => setTick((count) => count + 1), []);

  return {
    reload,
    data: enabled ? (answer?.data ?? null) : null,
    stale: answer?.key !== key,
    error: enabled ? error : null,
  };
}
