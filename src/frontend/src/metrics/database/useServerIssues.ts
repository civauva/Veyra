import { api } from "../../api/client";
import type { AlertListItem, MetricRange, ServerEvent } from "../../api/types";
import { useMetricData } from "../useMetricData";

/** The alerts and events of a database server over a range, for the Performance chart to mark (VEY-232). */
export interface ServerIssues {
  /** The server's alerts that were open at any time of the range, resolved ones too. */
  alerts: AlertListItem[];
  /** The server's events of the range that need something, as the Simple Events area lists them. */
  events: ServerEvent[];
}

// A page holds 200 alerts at the most.
const mostAlerts = 200;

/**
 * The alerts that opened and the events of a database server over the range, read together for the Performance chart,
 * so a rise of a line can be matched with what went wrong then. The server keeps the alerts that opened in the window.
 * Null until both are read; it waits until the window is known, from the overview.
 *
 * @param engine - The engine.
 * @param server - The server.
 * @param range - The shared range.
 * @param window - The range's window, as the overview answered it, or null before it has.
 * @returns The issues' sources, or null.
 */
export function useServerIssues(
  engine: string,
  server: string,
  range: MetricRange,
  window: { from: string; to: string } | null,
): ServerIssues | null {
  // The key is the range alone: a range that ends now moves its window on every read, which asks again but keeps the
  // last answer on screen rather than starting from nothing.
  const { data } = useMetricData(
    `server-issues-${engine}-${server}-${range}`,
    async (signal) => {
      const [alerts, events] = await Promise.all([
        api.alerts(
          {
            days: 1,
            window: window ?? undefined,
            state: "all",
            rules: [],
            text: "",
            environment: null,
            kind: "database",
            block: `${engine} ${server}`,
            order: "newest",
            limit: mostAlerts,
          },
          null,
          signal,
        ),
        // The Simple read: the server leaves out the events it rates ok, as the heartbeat and the agent's own logins.
        api.databaseEvents(engine, server, range, true, signal),
      ]);

      return { alerts: alerts.items, events };
    },
    { waiting: window === null, choices: window ? `${window.from}~${window.to}` : "" },
  );

  return data;
}
