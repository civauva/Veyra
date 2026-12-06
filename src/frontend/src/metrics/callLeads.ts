import { keepView } from "../things/ThingParts";
import { isHidden } from "../ui/hidden";
import type { BandPick, Lead } from "../ui/instruments";
import { noUpperBoundMs } from "./latencyHeat";
import type { RouteName } from "./routeAddress";

/** What a search of Explore's traces keeps to. */
export interface TraceSearch {
  /** The service that received the requests. */
  service: string;
  /** Only the requests of this route, or every route. */
  route?: RouteName | null;
  /** Attributes the requests must carry, as `[key, value]`. */
  attributes?: [string, string][];
  /** A box of time and durations, as one drawn on a route's dots; the range when left out. */
  box?: BandPick | null;
}

/**
 * Explore's traces for a search (ADR 0058, "Drilling in"): the service, the route as `http.route`, any other
 * attributes, and a box's window and durations, in the range and environment the address holds.
 *
 * @param search - What to keep to.
 * @param params - The address now, for the range and the environment.
 * @returns The address of Explore's traces.
 */
export function exploreTraces(search: TraceSearch, params: URLSearchParams): string {
  const query = new URLSearchParams({ service: search.service });

  if (search.route) {
    query.append("attribute", `http.route:${search.route.route}`);
  }

  for (const [key, value] of search.attributes ?? []) {
    query.append("attribute", `${key}:${value}`);
  }

  const box = search.box ?? null;

  if (box && box.low > 0) {
    query.set("min", String(Math.floor(box.low)));
  }

  if (box && box.high < noUpperBoundMs) {
    query.set("max", String(Math.ceil(box.high)));
  }

  const kept = keepView(`/explore/traces?${query.toString()}`, params);

  if (!box) {
    return kept;
  }

  // The box's window stands in for the range.
  const [path, rest = ""] = kept.split("?");
  const next = new URLSearchParams(rest);

  next.delete("range");
  next.set("from", box.from);
  next.set("to", box.to);

  return `${path}?${next.toString()}`;
}

/**
 * The attribute a statement is named by: its `db.query.summary` when the server says so, else its text. Without the
 * server's word, as in the routes' calls, a short name with no punctuation of SQL, such as `SELECT orders`, is taken
 * for a summary.
 *
 * @param target - The statement as listed.
 * @param summarized - Whether the server said it is a summary, when it said.
 * @returns The attribute's key.
 */
export function statementKey(target: string, summarized?: boolean): "db.query.summary" | "db.query.text" {
  if (summarized !== undefined) {
    return summarized ? "db.query.summary" : "db.query.text";
  }

  const words = target.trim().split(/\s+/);

  return words.length <= 4 && !/[()=,*?$'"`;]/.test(target) ? "db.query.summary" : "db.query.text";
}

/**
 * Where a statement a route ran leads: Explore's traces of the route that ran it. A statement whose text the person's
 * teams hide leads nowhere, as searching for it would show the text.
 *
 * @param service - The service.
 * @param route - The route that ran it.
 * @param target - The statement as listed.
 * @param summarized - Whether the server said it is a summary, when it said.
 * @param params - The address now.
 * @returns The lead, or null for a hidden statement.
 */
export function statementLead(
  service: string,
  route: RouteName,
  target: string,
  summarized: boolean | undefined,
  params: URLSearchParams,
): Lead | null {
  if (isHidden(target) || !target) {
    return null;
  }

  return {
    href: exploreTraces({ service, route, attributes: [[statementKey(target, summarized), target]] }, params),
    says: "Click to find the requests that ran it",
  };
}

/**
 * Where a host a route called leads: its page when Veyra watches it, else Explore's traces of the route that called
 * it, by `server.address`.
 *
 * @param service - The service.
 * @param route - The route that called it.
 * @param target - The host.
 * @param watched - Whether Veyra watches a host of that name.
 * @param params - The address now.
 * @returns The lead.
 */
export function hostLead(
  service: string,
  route: RouteName,
  target: string,
  watched: boolean,
  params: URLSearchParams,
): Lead {
  if (watched) {
    return { href: keepView(`/hosts/${encodeURIComponent(target)}`, params), says: `Click to open ${target}` };
  }

  return {
    href: exploreTraces({ service, route, attributes: [["server.address", target]] }, params),
    says: "Click to find the requests that called it",
  };
}
