import { useCallback, useEffect, useState } from "react";

import { api } from "../api/client";
import type { AuditRecord, Team, TopologyCatalog } from "../api/types";

/** What {@link useTeams} returns. */
export interface TeamsState {
  /** Every team, Everyone first; null before the first answer. */
  teams: Team[] | null;
  /** Why the last read failed, or null. */
  error: string | null;
  /** Reads the teams again, after a change. */
  reload(): Promise<void>;
}

/**
 * Every team with its members (ADR 0047), read once and again on demand.
 *
 * @returns The teams, the last error, and a way to read them again.
 */
export function useTeams(): TeamsState {
  const [teams, setTeams] = useState<Team[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(
    () =>
      api
        .listTeams()
        .then((answer) => {
          setTeams(answer);
          setError(null);
        })
        .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure))),
    [],
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  return { teams, error, reload };
}

/**
 * The topology catalog, for the names of the systems a scope lists and how many blocks each holds (ADR 0043). Only
 * people whose teams open the Topology may read it; for anyone else the answer is empty and the chips keep IDs.
 *
 * @returns The catalog, empty until it arrives or when it is refused.
 */
export function useCatalog(): TopologyCatalog {
  const [catalog, setCatalog] = useState<TopologyCatalog>({ systems: [], nodes: [], edges: [] });

  useEffect(() => {
    const controller = new AbortController();

    api
      .topologyCatalog(controller.signal)
      .then(setCatalog)
      .catch(() => undefined);

    return () => controller.abort();
  }, []);

  return catalog;
}

/** How far back the recent changes look. */
const recentDays = 90;

/**
 * The newest changes to teams from the audit trail (ADR 0041, ADR 0047): who made, changed, or deleted a team, and who
 * was put in or taken out. Only asked when the person may read the trail.
 *
 * @param enabled - Whether the person may read the audit trail.
 * @param target - Only the changes to one team, by its name; every team's when left out.
 * @param limit - How many to show.
 * @returns The records, newest first, or null before they arrive, when refused, or when not asked.
 */
export function useTeamChanges(enabled: boolean, target: string | null = null, limit = 4): AuditRecord[] | null {
  const [records, setRecords] = useState<AuditRecord[] | null>(null);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    const controller = new AbortController();
    const params = new URLSearchParams({
      action: "veyra.access.team*",
      from: new Date(Date.now() - recentDays * 86_400_000).toISOString(),
      limit: String(limit),
    });

    if (target) {
      params.set("target", target);
    }

    api
      .auditRecords(params, controller.signal)
      .then((page) => setRecords(page.records.slice(0, limit)))
      .catch(() => setRecords(null));

    return () => controller.abort();
  }, [enabled, target, limit]);

  return enabled ? records : null;
}
