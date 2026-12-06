import { api } from "../../api/client";
import type { MetricRange, ServerBackups, ServerOverview } from "../../api/types";
import { useMetricData, type MetricDataState } from "../useMetricData";

/**
 * A SQL Server's overview in one read (ADR 0025): the machine, the figures with their change, performance, storage,
 * blocking, and coverage. It asks again on the shell's refresh, as every screen's data does (ADR 0022).
 *
 * @param engine - The engine, such as `microsoft.sql_server`.
 * @param server - The server.
 * @param range - The range of the top bar.
 * @param system - Whether the server's own databases count too (VEY-66).
 * @returns The overview, whether the server sent nothing yet, and the latest error.
 */
export function useServerOverview(
  engine: string,
  server: string,
  range: MetricRange,
  system: boolean,
): MetricDataState<ServerOverview> {
  return useMetricData(
    `server-overview-${engine}-${server}-${range}`,
    (signal) => api.databaseOverview(engine, server, range, system, signal),
    { choices: String(system) },
  );
}

/**
 * A SQL Server's backups of the range (ADR 0025): each backup, each day, the last 7 days, and freshness per database.
 *
 * @param engine - The engine.
 * @param server - The server.
 * @param range - The range of the top bar.
 * @param system - Whether the server's own databases count too.
 * @returns The backups, whether the server sent nothing yet, and the latest error.
 */
export function useServerBackups(
  engine: string,
  server: string,
  range: MetricRange,
  system: boolean,
): MetricDataState<ServerBackups> {
  return useMetricData(
    `server-backups-${engine}-${server}-${range}`,
    (signal) => api.databaseBackups(engine, server, range, system, signal),
    { choices: String(system) },
  );
}

/**
 * A SQL Server's backups of one window inside the range, such as a day picked on the grid of days, read from the server
 * for that window alone (ADR 0058: the server filters, the browser never does), or nothing while no window is picked.
 *
 * @param engine - The engine.
 * @param server - The server.
 * @param window - The window, written `from~to`, or null for none.
 * @param system - Whether the server's own databases count too.
 * @returns The window's backups, or null without a window.
 */
export function useServerBackupsOf(
  engine: string,
  server: string,
  window: MetricRange | null,
  system: boolean,
): MetricDataState<ServerBackups | null> {
  return useMetricData<ServerBackups | null>(
    `server-backups-of-${engine}-${server}-${window ?? "none"}`,
    (signal) => (window ? api.databaseBackups(engine, server, window, system, signal) : Promise.resolve(null)),
    { choices: String(system), paused: window === null },
  );
}
