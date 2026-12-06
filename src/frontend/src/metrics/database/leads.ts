import { carryTime } from "../../time/carryTime";
import { cellPick } from "../../ui/instruments";
import { waitsPickKey } from "./waitsWords";

/**
 * Where a database server's marks lead (ADR 0058, "Drilling in"): its areas, a statement's own page, and a moment on
 * Live. Every address keeps the time range the current address holds, and only that; an area's own filters stay its
 * own. Screens build their marks' leads from these, so a statement named anywhere opens the same page.
 */

/**
 * A database server's page, or one of its areas.
 *
 * @param engine - The engine, as `db.system.name` spells it.
 * @param server - The server.
 * @param area - The area, such as `storage`; the server's Now when left out.
 * @returns The path, without the range.
 */
export function serverPath(engine: string, server: string, area?: string): string {
  const base = `/databases/${encodeURIComponent(engine)}/${encodeURIComponent(server)}`;

  return area && area !== "now" && area !== "overview" ? `${base}/${encodeURIComponent(area)}` : base;
}

/**
 * A database server's area, keeping the range, with the area's own query or a part to scroll to when given.
 *
 * @param engine - The engine.
 * @param server - The server.
 * @param area - The area, such as `backups`.
 * @param current - The address's query parameters now.
 * @param extra - The area's own query, such as `{ day: "2026-11-30" }`, and `hash` for a part to scroll to.
 * @returns The address.
 */
export function areaHref(
  engine: string,
  server: string,
  area: string,
  current: URLSearchParams,
  extra: { query?: Record<string, string>; hash?: string } = {},
): string {
  const query = new URLSearchParams(extra.query ?? {}).toString();
  const path = `${serverPath(engine, server, area)}${query ? `?${query}` : ""}${extra.hash ? `#${extra.hash}` : ""}`;

  return carryTime(path, current);
}

/**
 * A statement's own page under its server (`/databases/:engine/:server/queries/:hash`), keeping the range; with a
 * plan, the page opens on that plan.
 *
 * @param engine - The engine.
 * @param server - The server.
 * @param hash - The statement's query hash.
 * @param current - The address's query parameters now.
 * @param plan - A plan hash to open the page on.
 * @returns The address.
 */
export function statementHref(
  engine: string,
  server: string,
  hash: string,
  current: URLSearchParams,
  plan?: string | null,
): string {
  const path = `${serverPath(engine, server)}/queries/${encodeURIComponent(hash)}`;

  return carryTime(plan ? `${path}?plan=${encodeURIComponent(plan)}` : path, current);
}

/**
 * Live as it was at a moment, keeping the range, as a moment of a server's chart opens it.
 *
 * @param engine - The engine.
 * @param server - The server.
 * @param at - The moment, as an ISO instant.
 * @param current - The address's query parameters now.
 * @returns The address.
 */
export function liveAtHref(engine: string, server: string, at: string, current: URLSearchParams): string {
  return areaHref(engine, server, "live", current, { query: { at } });
}

/**
 * The Waits area with wait types picked over a window, as a wait type named elsewhere opens it; the range stays.
 *
 * @param engine - The engine.
 * @param server - The server.
 * @param current - The address's query parameters now.
 * @param pick - The window and the wait types, by SQL Server's names.
 * @returns The address.
 */
export function waitsHref(
  engine: string,
  server: string,
  current: URLSearchParams,
  pick: { from: string; to: string; types: string[] },
): string {
  return areaHref(engine, server, "waits", current, {
    query: { [waitsPickKey]: cellPick.write({ from: pick.from, to: pick.to, rows: pick.types }) },
  });
}

/**
 * The area of the address for a tab of the server's screen: the Databases tab is the Storage area, the area that holds
 * each database's details in both looks; the Overview is the server's own address.
 *
 * @param tab - The tab, such as `databases`.
 * @returns The area, or undefined for the Overview.
 */
export function areaOfTab(tab: string): string | undefined {
  if (tab === "overview" || tab === "now") {
    return undefined;
  }

  return tab === "databases" ? "storage" : tab;
}

/**
 * The area's own address for one that names the area as `?tab=`, as links older than areas do, keeping the rest of the
 * query and the part to scroll to; null when the path already names the area, or the screen has no such tab. Moving
 * there, the area's links, Back, and a shared link all name it the same way (ADR 0058).
 *
 * @param engine - The engine.
 * @param server - The server.
 * @param area - The area the path names, if any.
 * @param params - The address's query.
 * @param hash - The part to scroll to, with its `#`, or empty.
 * @param isTab - Whether the screen has a tab of that name.
 * @returns The address to move to, or null.
 */
export function movedTabAddress(
  engine: string,
  server: string,
  area: string | undefined,
  params: URLSearchParams,
  hash: string,
  isTab: (tab: string) => boolean,
): string | null {
  const tab = params.get("tab");

  if (area !== undefined || tab === null || !isTab(tab)) {
    return null;
  }

  const kept = new URLSearchParams(params);

  kept.delete("tab");

  const query = kept.toString();

  return `${serverPath(engine, server, areaOfTab(tab))}${query ? `?${query}` : ""}${hash}`;
}
