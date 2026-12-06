import { cellCodec, type CellPick, type PickCodec, type TableSort } from "../ui/instruments";

/** A route of a service, as its page's address names it. */
export interface RouteName {
  /** The HTTP method, or null when the SDK sends none. */
  method: string | null;
  /** The route template, as `/orders/{id}`, or `(none)`. */
  route: string;
}

/**
 * A route as one piece of an address and as people read it: the method, a space, and the template.
 *
 * @param name - The route.
 * @returns For example `POST /orders`, or `/orders` without a method.
 */
export function routeKey({ method, route }: RouteName): string {
  return method ? `${method} ${route}` : route;
}

/**
 * Reads a route back from its key.
 *
 * @param key - As {@link routeKey} writes it, already decoded from the address.
 * @returns The method, when the key starts with one in capitals, and the template.
 */
export function readRouteKey(key: string): RouteName {
  const match = /^([A-Z_]+) (.+)$/.exec(key);

  return match?.[1] && match[2] ? { method: match[1], route: match[2] } : { method: null, route: key };
}

/**
 * Where a route's own page is (ADR 0058, "Items"): under its service, the key encoded as one piece of the path.
 *
 * @param service - The service.
 * @param name - The route.
 * @returns For example `/services/orders-api/routes/POST%20%2Forders`.
 */
export function routePagePath(service: string, name: RouteName): string {
  return `/services/${encodeURIComponent(service)}/routes/${encodeURIComponent(routeKey(name))}`;
}

/**
 * The one builder of a route page's address, for every screen that links to a route (an alert, a span, a bar), so
 * the links agree: `routePath("orders-api", "POST", "/orders", "range=1h")` is
 * `/services/orders-api/routes/POST%20%2Forders?range=1h`.
 *
 * @param service - The service.
 * @param method - The HTTP method, or null when the route is known by its path only.
 * @param route - The route, such as `/orders/{id}`.
 * @param search - Query parameters to add, without the question mark, or none.
 * @returns The address.
 */
export function routePath(service: string, method: string | null, route: string, search?: string): string {
  const path = routePagePath(service, { method, route });

  return search ? `${path}?${search.replace(/^\?/, "")}` : path;
}

/** The columns the routes read sorts by. */
const sortableColumns = new Set(["route", "requests", "errors", "p50", "p95", "p99", "share"]);

/**
 * The order the routes read takes, from the order the table keeps in the address: `p95.desc` is `-p95`.
 *
 * @param sort - The table's order, or null for the server's default.
 * @returns The read's `sort`, or undefined for its default and for a column the read does not sort by, such as one
 *   typed into the address.
 */
export function serverSort(sort: TableSort | null): string | undefined {
  if (!sort || !sortableColumns.has(sort.key)) {
    return undefined;
  }

  return sort.direction === "desc" ? `-${sort.key}` : sort.key;
}

/**
 * The pick of a service's Routes area: cells of the latency heat map, written `from~to~row,row` as {@link cellPick}
 * writes them, or a window alone, `from~to`, as a moment of the Now area's charts leads to it. A window alone covers
 * every duration, so it reads with no rows.
 */
export const routesPick: PickCodec<CellPick> = cellCodec(true);
