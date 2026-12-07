import type { AdviceKind, AdviceSort, AdviceSource } from "../api/types";

/** Every source, in the order the filter lists them (ADR 0067). */
export const adviceSources: readonly AdviceSource[] = ["Alert", "NPlusOne", "SqlServer", "Tuning"];

/** Every kind of thing advice can be about, in the order of the menu's Inventory. */
export const adviceKinds: readonly AdviceKind[] = ["service", "database", "host", "container", "job", "check"];

/** The Advice screen's filters, as its address holds them and the server takes them (ADR 0067). */
export interface AdviceFilters {
  /** The sources; empty for every one. */
  sources: AdviceSource[];
  /** The kind of thing; null for every kind. */
  kind: AdviceKind | null;
  /** The environment; null for every one. */
  environment: string | null;
  /** One thing's id, as pins name it; null for every thing. */
  thing: string | null;
  /** The order. */
  sort: AdviceSort;
}

/** The address's names of the shared time range (ADR 0022), which every link keeps. */
const rangeNames = ["range", "from", "to"];

/**
 * The filters an address holds. A value the server would refuse, such as an unknown source, is left out, so an old or
 * mistyped link still opens the list.
 *
 * @param params - The address's query.
 * @returns The filters; every source, kind, environment, and thing, by impact, when the address names none.
 */
export function readAdviceFilters(params: URLSearchParams): AdviceFilters {
  const sources = adviceSources.filter((source) => params.getAll("source").includes(source));
  const kind = adviceKinds.find((one) => one === params.get("kind")) ?? null;

  return {
    sources,
    kind,
    environment: params.get("environment") || null,
    thing: params.get("thing") || null,
    sort: params.get("sort") === "newest" ? "newest" : "impact",
  };
}

/**
 * The Advice screen's address for filters, keeping the time range of the address now and nothing else, so a choice
 * starts again from the first page.
 *
 * @param filters - The filters.
 * @param current - The address's query now.
 * @returns For example `/advice?range=7d&kind=host`.
 */
export function adviceAddress(filters: AdviceFilters, current: URLSearchParams): string {
  const next = new URLSearchParams();

  for (const name of rangeNames) {
    const value = current.get(name);

    if (value !== null) {
      next.set(name, value);
    }
  }

  for (const source of filters.sources) {
    next.append("source", source);
  }

  const optional: [string, string | null][] = [
    ["kind", filters.kind],
    ["environment", filters.environment],
    ["thing", filters.thing],
    ["sort", filters.sort === "impact" ? null : filters.sort],
  ];

  for (const [name, value] of optional) {
    if (value) {
      next.set(name, value);
    }
  }

  const search = next.toString();

  return search ? `/advice?${search}` : "/advice";
}

/**
 * The Advice screen filtered to one thing, as a thing's Advice area leads to it.
 *
 * @param thing - The thing's id.
 * @param current - The address's query now, whose time range the screen keeps.
 * @returns For example `/advice?range=24h&thing=host%3A%3Aweb-01`.
 */
export function thingAdviceAddress(thing: string, current: URLSearchParams): string {
  return adviceAddress({ sources: [], kind: null, environment: null, thing, sort: "impact" }, current);
}
