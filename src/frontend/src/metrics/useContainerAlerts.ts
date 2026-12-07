import { useEffect, useState } from "react";

import { api } from "../api/client";
import type { AlertListItem } from "../api/types";

/**
 * The open container alerts of a host, the critical first. Without them, the rows are drawn without marks rather than
 * claiming all is well.
 *
 * @param host - The host the containers run on.
 * @returns The alerts; empty until they load or when they cannot.
 */
export function useContainerAlerts(host: string): AlertListItem[] {
  const [alerts, setAlerts] = useState<AlertListItem[]>([]);

  useEffect(() => {
    const controller = new AbortController();

    api
      .alerts(
        // The server keeps this host's container alerts, the critical first (VEY-68).
        {
          days: 1,
          state: "open",
          rules: ["container-restarts", "container-memory"],
          text: "",
          environment: null,
          kind: "container",
          part: host,
          order: "worst",
          limit: 200,
        },
        null,
        controller.signal,
      )
      .then((page) => setAlerts(page.items))
      .catch(() => {
        if (!controller.signal.aborted) {
          setAlerts([]);
        }
      });

    return () => controller.abort();
  }, [host]);

  return alerts;
}
