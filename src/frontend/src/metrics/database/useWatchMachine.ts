import { useCallback, useEffect, useState } from "react";

import { api } from "../../api/client";
import { useIsAdmin } from "../../session/useIsAdmin";
import { watchOffer, type MachineOffer } from "./machineWatch";

/** What {@link useWatchMachine} gives a screen. */
export interface WatchMachineState {
  /** The agent and machine Veyra can watch, or null when there is nothing to offer. */
  offer: MachineOffer | null;
  /** The machine now watched, after the click; null before. */
  watching: string | null;
  /** Whether the change is being saved. */
  saving: boolean;
  /** What went wrong saving it, or null. */
  error: string | null;
  /** Turns on the host reads of the agent, keeping its other choices. */
  watch: () => void;
}

/**
 * Whether a SQL Server's machine can be watched in one click, and the click (VEY-107, ADR 0040). Only Admins change an
 * agent, so for anyone else it reads nothing and offers nothing.
 *
 * @param serverName - The server's name in Veyra; empty for a server that is not a SQL Server, which offers nothing.
 * @returns The offer and the action.
 */
export function useWatchMachine(serverName: string): WatchMachineState {
  const admin = useIsAdmin();
  const [offer, setOffer] = useState<MachineOffer | null>(null);
  const [watching, setWatching] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!admin || !serverName) {
      return undefined;
    }

    const controller = new AbortController();

    Promise.all([api.sqlServers(controller.signal), api.agents(controller.signal)]).then(
      ([servers, agents]) => setOffer(watchOffer(serverName, servers, agents)),
      () => {
        // Without the settings there is nothing to offer; the screen itself does not depend on them.
      },
    );

    return () => controller.abort();
  }, [admin, serverName]);

  const watch = useCallback(() => {
    if (!offer) {
      return;
    }

    const { agent } = offer;
    setSaving(true);
    setError(null);
    api
      .setAgentHost(agent.id, {
        host: true,
        eventLog: agent.eventLog,
        iis: agent.iis,
        docker: agent.docker,
        environment: agent.hostEnvironment,
      })
      .then(
        () => {
          setWatching(offer.hostName);
          setOffer(null);
        },
        (failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)),
      )
      .finally(() => setSaving(false));
  }, [offer]);

  return { offer: admin && serverName ? offer : null, watching, saving, error, watch };
}
