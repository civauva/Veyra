import { serverName } from "../alerts/ruleWords";

/** The kinds of thing a person can pin, as the server's thing ids name them (ADR 0058). */
export type ThingKind = "service" | "host" | "database" | "container" | "job" | "check";

/** A thing read from its id. */
export interface ThingRef {
  /** Its kind. */
  kind: ThingKind;
  /** Its environment; empty for none. */
  environment: string;
  /**
   * Its name; for a database server, its engine and server, such as `microsoft.sql_server sql-01`; for a job and a
   * check, the id its page's address uses.
   */
  name: string;
}

const kinds = new Set<string>(["service", "host", "database", "container", "job", "check"]);

/**
 * Reads a thing id, `kind:environment:name`, as the server writes it for pins and blocks.
 *
 * @param id - The id.
 * @returns The thing, or null when the id is not one; a name may hold colons.
 */
export function readThingId(id: string): ThingRef | null {
  const first = id.indexOf(":");
  const second = first < 0 ? -1 : id.indexOf(":", first + 1);

  if (second < 0) {
    return null;
  }

  const kind = id.slice(0, first);
  const name = id.slice(second + 1);

  return kinds.has(kind) && name ? { kind: kind as ThingKind, environment: id.slice(first + 1, second), name } : null;
}

/**
 * Where a thing's page is (ADR 0058). A container is named with its host, `web-01/shop-api`; one pinned by its name
 * alone, before containers had pages, opens the Containers list, found by name.
 *
 * @param thing - The thing.
 * @returns For example `/services/Orders.API` or `/databases/microsoft.sql_server/sql-01`.
 */
export function thingPath(thing: ThingRef): string {
  switch (thing.kind) {
    case "service":
      return `/services/${encodeURIComponent(thing.name)}`;
    case "host":
      return `/hosts/${encodeURIComponent(thing.name)}`;
    case "database": {
      const [engine = "", ...server] = thing.name.split(" ");

      return `/databases/${encodeURIComponent(engine)}/${encodeURIComponent(server.join(" "))}`;
    }
    case "container": {
      const slash = thing.name.indexOf("/");

      return slash > 0
        ? `/containers/${encodeURIComponent(thing.name.slice(0, slash))}/${encodeURIComponent(thing.name.slice(slash + 1))}`
        : `/containers?search=${encodeURIComponent(thing.name)}`;
    }
    case "job":
      return `/jobs/${encodeURIComponent(thing.name)}`;
    case "check":
      return `/checks/${encodeURIComponent(thing.name)}`;
  }
}

/**
 * A thing's page in its own environment (ADR 0058). One service may run in several environments, so its page names
 * the one meant; other things have one page whatever the environment.
 *
 * @param thing - The thing.
 * @param area - An area of its page to open; none for the page as it opens.
 * @returns For example `/services/orders/routes?environment=production` or `/hosts/web-01`.
 */
export function thingAddress(thing: ThingRef, area?: string): string {
  const path = area ? `${thingPath(thing)}/${encodeURIComponent(area)}` : thingPath(thing);

  return thing.kind === "service" && thing.environment
    ? `${path}?${new URLSearchParams({ environment: thing.environment }).toString()}`
    : path;
}

/**
 * A thing the way people say it.
 *
 * @param thing - The thing.
 * @returns Its name; a database server with its engine, such as `SQL Server sql-01`.
 */
export function thingLabel(thing: ThingRef): string {
  return thing.kind === "database" ? serverName(thing.name) : thing.name;
}
