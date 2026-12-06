import { selectableSeverities, type ExploreSignal, type Severity } from "../api/types";
import { levelWord } from "../logs/levelWords";
import { termText } from "../logs/queryText";
import { carryTime } from "../time/carryTime";

/*
 * Explore's addresses (ADR 0058): one screen for logs, traces, and metrics at /explore/<signal>, with the query in
 * `q` and the shared time range in `range`, `from`, and `to`. Switching tabs keeps both; each tab's own choices stay
 * its own.
 */

/** Explore's tabs, in their order. */
export const exploreSignals: readonly ExploreSignal[] = ["logs", "traces", "metrics"];

/** What each tab is called. */
export const signalNames: Record<ExploreSignal, string> = { logs: "Logs", traces: "Traces", metrics: "Metrics" };

/** The address parameters a switch of tab keeps: the query, the time range, and the environment. */
const kept = ["q", "range", "from", "to", "environment"] as const;

/**
 * A tab's path.
 *
 * @param signal - The tab.
 * @returns Its path, without a query.
 */
export function explorePath(signal: ExploreSignal): string {
  return `/explore/${signal}`;
}

/**
 * The address of another tab with the same query and time range (ADR 0058). The tab's own choices, such as a log
 * line's surroundings or a trace order, are left behind, since they mean nothing on the other tab.
 *
 * @param signal - The tab to open.
 * @param params - The address's parameters now.
 * @returns The tab's address.
 */
export function switchTab(signal: ExploreSignal, params: URLSearchParams): string {
  const next = new URLSearchParams();

  for (const key of kept) {
    const value = params.get(key);

    if (value !== null && value !== "") {
      next.set(key, value);
    }
  }

  const search = next.toString();

  return search ? `${explorePath(signal)}?${search}` : explorePath(signal);
}

/**
 * The address of a query on a tab, as links into Explore from elsewhere open it. Given the address's parameters, it
 * keeps the range they hold, through carryTime; without them, Explore opens over its own range.
 *
 * @param signal - The tab.
 * @param query - The query, in the language of ADR 0024.
 * @param current - The parameters of the address the link is on, whose range the link keeps; left out for none.
 * @returns The address.
 */
export function exploreQuery(signal: ExploreSignal, query: string, current?: URLSearchParams): string {
  const trimmed = query.trim();
  const address = trimmed
    ? `${explorePath(signal)}?${new URLSearchParams({ q: trimmed }).toString()}`
    : explorePath(signal);

  return current ? carryTime(address, current) : address;
}

/**
 * The address of a tab with parameters of its own, as links into Explore from other screens open it (ADR 0058): a
 * query, a window or a range, and a tab's own choices, such as the trace list's `show` and `order` or the line the
 * logs open around. On the logs tab the Log explorer's older filters, such as `service` and `severity`, are written
 * as terms of the query, so every link into the logs has one shape and the logs read it once. A link that keeps the
 * range of the screen it is on wraps this in carryTime.
 *
 * @param signal - The tab.
 * @param params - The parameters, as a query string, parameters, or names and values.
 * @returns The address.
 */
export function exploreWith(signal: ExploreSignal, params: string | URLSearchParams | Record<string, string>): string {
  const given = new URLSearchParams(params);
  const search = (signal === "logs" ? (absorbLogFilters(given) ?? given) : given).toString();

  return search ? `${explorePath(signal)}?${search}` : explorePath(signal);
}

/** The Log explorer's own filters of older links, which Explore writes as terms of its one query. */
const logFilterKeys = ["service", "severity", "text", "traceId", "attribute"] as const;

/**
 * The address with the Log explorer's older filters written into the query (ADR 0058): `service`, `severity`, `text`,
 * `traceId`, and `attribute` become `service:`, `level>=`, words, `trace:`, and `key:value` terms, joined to the
 * query with AND. So a saved link shows its filters in the bar, and they stay when the tab switches.
 *
 * @param params - The address's parameters.
 * @returns The new parameters, or null when there is nothing to write.
 */
export function absorbLogFilters(params: URLSearchParams): URLSearchParams | null {
  if (!logFilterKeys.some((key) => params.has(key))) {
    return null;
  }

  const terms: string[] = [];
  const services = params.getAll("service").filter((service) => service.trim() !== "");

  // Several services are any of them, as the parameter was; the query writes them as repeated terms, which mean the same.
  terms.push(...services.map((service) => termText("service", service.trim())));

  const severity = params.get("severity");

  if (selectableSeverities.includes(severity as Severity)) {
    terms.push(termText("level", levelWord[severity as Severity], ">="));
  }

  const text = params.get("text")?.trim();

  if (text) {
    terms.push(...text.split(/\s+/).map((word) => termText("text", word)));
  }

  const traceId = params.get("traceId")?.trim();

  if (traceId) {
    terms.push(termText("trace", traceId));
  }

  for (const pair of params.getAll("attribute")) {
    const colon = pair.indexOf(":");

    if (colon > 0) {
      terms.push(termText("attribute", pair.slice(colon + 1), ":", pair.slice(0, colon)));
    }
  }

  const next = new URLSearchParams(params);

  for (const key of logFilterKeys) {
    next.delete(key);
  }

  const query = [params.get("q")?.trim() ?? "", ...terms].filter((part) => part !== "").join(" AND ");

  if (query) {
    next.set("q", query);
  }

  return next;
}

/**
 * Where an address of the screens Explore replaced leads now (ADR 0058), for the redirects and their coverage test:
 * `/logs` and `/traces` to their tabs with every parameter kept, since their query and filters mean the same there;
 * `/metrics` to its tab with its metric search moved from `q` to `find`, since `q` is Explore's query now.
 *
 * @param old - The old path: `/logs`, `/traces`, or `/metrics`.
 * @param search - The old query, changed in place to the new one.
 * @returns The new path, without the query.
 */
export function exploreFor(old: "/logs" | "/traces" | "/metrics", search: URLSearchParams): string {
  if (old === "/metrics") {
    const find = search.get("q");

    search.delete("q");

    if (find !== null && find !== "") {
      search.set("find", find);
    }

    return explorePath("metrics");
  }

  return explorePath(old === "/logs" ? "logs" : "traces");
}
