import type { DatabaseServerRow, HostRow, ServiceRow } from "../api/types";
import { api } from "../api/client";
import { useShell } from "../app/shellContext";
import { useThingCounts } from "../things/useThingCounts";
import { listQuery } from "./listQuery";
import { fineOf, withNeedsYou } from "./needsYou";
import { useResourcePages, type ResourcePages } from "./useResourcePages";

/** One kind's list of what needs you, with how many more of that kind are fine. */
export interface NeedsYouList<Row> {
  /** The rows the server sent: only what is critical, warning, or silent, worst first, a page at a time. */
  list: ResourcePages<unknown, Row>;
  /** How many more of that kind are fine, or null when not known, as under a search the counts do not follow. */
  fine: number | null;
}

/** The hosts, services, and database servers that need you, as one screen shows them together. */
export interface NeedsYouLists {
  /** The hosts that need you; containers are left to their own list. */
  hosts: NeedsYouList<HostRow>;
  /** The services that need you. */
  services: NeedsYouList<ServiceRow>;
  /** The database servers that need you. */
  databases: NeedsYouList<DatabaseServerRow>;
}

/**
 * Reads what needs you of each kind from the server's lists (VEY-242): the Hosts, Services, and Databases lists asked
 * for only what is critical, warning, or silent, so no row is hidden in the browser. The menu's counts say how many
 * there are of each kind; a search narrows the lists but not the counts, so then how many more are fine is not said.
 *
 * @param search - The words the lists keep to, or empty for none.
 * @param environment - The environment the lists keep to, or null for all.
 * @returns Each kind's list and how many more of it are fine.
 */
export function useNeedsYouLists(search: string, environment: string | null): NeedsYouLists {
  const { time } = useShell();
  const counts = useThingCounts(environment).counts;
  const query = listQuery(new URLSearchParams(search ? { search } : {}), time, environment, ["search"]);
  const request = () => withNeedsYou(query.request(), true);
  const hosts = useResourcePages(`hosts|${query.key}`, (cursor, signal) => {
    const asked = request();

    return api.resourceHosts({ ...asked, filters: { ...asked.filters, kind: "host" }, cursor }, signal);
  });
  const services = useResourcePages(`services|${query.key}`, (cursor, signal) =>
    api.resourceServices({ ...request(), cursor }, signal),
  );
  const databases = useResourcePages(`databases|${query.key}`, (cursor, signal) =>
    api.resourceDatabases({ ...request(), cursor }, signal),
  );

  return {
    hosts: { list: hosts, fine: search ? null : fineOf(counts?.hosts ?? null, hosts) },
    services: { list: services, fine: search ? null : fineOf(counts?.services ?? null, services) },
    databases: { list: databases, fine: search ? null : fineOf(counts?.databases ?? null, databases) },
  };
}
