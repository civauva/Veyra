import { Navigate, useLocation, useParams, type Params } from "react-router";

import { exploreFor } from "../explore/exploreAddress";

/** An address that moved (ADR 0058), and where it leads now. */
export interface MovedRoute {
  /** The old path, as the router matches it. */
  from: string;
  /**
   * The new address.
   *
   * @param params - The old path's parameters.
   * @param search - The old query, which the new address may change; what is left of it is kept.
   * @returns The new path, without the query.
   */
  to(params: Readonly<Params>, search: URLSearchParams): string;
}

/** A path segment, encoded again after the router decoded it. */
function part(value: string | undefined): string {
  return encodeURIComponent(value ?? "");
}

/**
 * The addresses ADR 0058 moved: the kinds' lists out of Resources, things' pages out of Metrics, a database server's
 * tab into its area, uptime checks to Checks, and Logs, Traces, and Metrics into Explore's tabs (a trace keeps its
 * page). Bookmarks and links in old alerts and digests still arrive.
 */
export const movedRoutes: MovedRoute[] = [
  { from: "/resources/services", to: () => "/services" },
  {
    from: "/resources/hosts",
    to: (_, search) => {
      const kind = search.get("kind");

      search.delete("kind");

      return kind === "container" ? "/containers" : "/hosts";
    },
  },
  { from: "/resources/databases", to: () => "/databases" },
  { from: "/metrics/services/:service", to: (params) => `/services/${part(params.service)}` },
  { from: "/metrics/hosts/:host", to: (params) => `/hosts/${part(params.host)}` },
  {
    from: "/metrics/databases/:engine/:server",
    to: (params, search) => {
      const tab = search.get("tab");

      search.delete("tab");

      return `/databases/${part(params.engine)}/${part(params.server)}${tab && tab !== "overview" ? `/${part(tab)}` : ""}`;
    },
  },
  {
    from: "/metrics/databases/:engine/:server/queries/:hash",
    to: (params) => `/databases/${part(params.engine)}/${part(params.server)}/queries/${part(params.hash)}`,
  },
  { from: "/logs", to: (_, search) => exploreFor("/logs", search) },
  { from: "/traces", to: (_, search) => exploreFor("/traces", search) },
  { from: "/metrics", to: (_, search) => exploreFor("/metrics", search) },
  { from: "/uptime", to: () => "/checks" },
  { from: "/uptime/:id", to: (params) => `/checks/${part(params.id)}` },
];

/** Props for {@link Moved}. */
interface MovedProps {
  /** Where the old address leads now. */
  to: MovedRoute["to"];
}

/**
 * Leads an old address to its new one, keeping the query and the anchor, and replacing the old address in the
 * history, so Back does not return to it.
 */
export function Moved({ to }: MovedProps) {
  const params = useParams();
  const { search, hash } = useLocation();
  const query = new URLSearchParams(search);
  const path = to(params, query);
  const rest = query.toString();

  return <Navigate to={`${path}${rest ? `?${rest}` : ""}${hash}`} replace />;
}
