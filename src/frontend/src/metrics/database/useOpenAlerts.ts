import { api } from "../../api/client";
import type { AlertListItem, AlertRule, BlockKind } from "../../api/types";
import { useMetricData } from "../useMetricData";

/** How often a screen reads its open alerts again: a rule runs every minute at the most. */
const alertsRefreshMilliseconds = 60_000;

/** The most open alerts a page of the API holds; a block has one alert a rule and part at the most. */
const maxOpenAlerts = 200;

/** Which open alerts of a block {@link useOpenAlerts} reads, beyond the block itself. */
export interface OpenAlertsOf {
  /** Only the alerts about this part, such as a traced job's name on its service (ADR 0059); every part when left out. */
  part?: string | null;
  /** Only the alerts of this environment; every environment when left out or null. */
  environment?: string | null;
  /** Only the alerts of these rules, such as the job rules on a job's page (ADR 0059); every rule when left out. */
  rules?: AlertRule[];
}

/** What {@link useOpenAlerts} returns. */
export interface OpenAlerts {
  /** The alerts open now, or null until they are read or when they could not be. */
  alerts: AlertListItem[] | null;
  /** True when they could not be read, so null means unknown rather than not yet read. */
  failed: boolean;
}

/**
 * The open alerts of one host, service, or database server, kept fresh every minute (VEY-62). A screen reads them
 * once and hands them to everything that tells from them, such as the banner and the database server's overview, so
 * the two never disagree.
 *
 * @param kind - Whether the block is a host, a service, or a database server.
 * @param name - Its block name; for a database server, its engine and server, as `microsoft.sql_server sql-prod-01`.
 * @param of - Only the alerts of one part, environment, or set of rules, as a job's page reads its own; the server
 *   filters them.
 * @returns The alerts open now, and whether they could not be read.
 */
export function useOpenAlerts(kind: BlockKind, name: string, of: OpenAlertsOf = {}): OpenAlerts {
  const part = of.part ?? null;
  const environment = of.environment ?? null;
  const rules = of.rules ?? [];
  const { data, error } = useMetricData(
    `open-alerts-${kind}-${name}-${part ?? ""}-${environment ?? ""}-${rules.join(",")}`,
    async (signal) => {
      // The server keeps exactly this block's alerts, the worst first (VEY-68).
      const page = await api.alerts(
        {
          days: 1,
          state: "open",
          rules,
          text: "",
          environment,
          kind,
          block: name,
          ...(part ? { part } : {}),
          order: "worst",
          limit: maxOpenAlerts,
        },
        null,
        signal,
      );

      return page.items;
    },
    { refreshMs: alertsRefreshMilliseconds },
  );

  return { alerts: data, failed: data === null && error !== null };
}
