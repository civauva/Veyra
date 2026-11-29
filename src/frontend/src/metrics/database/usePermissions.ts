import { api } from "../../api/client";
import type { PermissionsView } from "../../api/types";
import { useMetricData } from "../useMetricData";

/**
 * What a SQL Server's monitoring login may not read, and on which platform (VEY-58, VEY-57). The agent checks every
 * 5 minutes, so the screen asks again every minute. No agent reads a PostgreSQL server, so it is not asked.
 *
 * @param engine - The server's engine, such as `microsoft.sql_server`.
 * @param server - The server.
 * @param postgres - Whether it is a PostgreSQL server, which is not asked.
 * @returns The permissions, or null before the answer and for PostgreSQL.
 */
export function usePermissions(engine: string, server: string, postgres = false): PermissionsView | null {
  const { data } = useMetricData(
    `permissions-${engine}-${server}`,
    (signal) => (postgres ? Promise.resolve(null) : api.databasePermissions(engine, server, signal)),
    { refreshMs: 60_000 },
  );

  return data ?? null;
}
