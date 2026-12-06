import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { useLocation } from "react-router";

import { carryTime } from "../../time/carryTime";
import { useHashPulse } from "../../ui/useHashPulse";
import { databaseDetailId } from "./drill";
import { areaHref, serverPath } from "./leads";

/**
 * The address of a part of the screen shown now, as a database's row: the same path and query, so the open area, the
 * range, and the filters stay, with the part's hash. A hash alone would lose the query, since the router keeps only
 * what an address names.
 *
 * @param location - The address now.
 * @param location.pathname - Its path.
 * @param location.search - Its query, with the leading `?` or empty.
 * @param id - The part's ID.
 * @returns The address.
 */
export function partHref(location: { pathname: string; search: string }, id: string): string {
  return `${location.pathname}${location.search}#${id}`;
}

/**
 * A database's details on its server's Storage area (the Databases tab in Forecast), as a database named on another
 * area leads to them (ADR 0058, "Drilling in"), keeping the range.
 *
 * @param engine - The engine.
 * @param server - The server.
 * @param name - The database.
 * @param current - The address's query parameters now.
 * @returns The address.
 */
export function databaseDetailHref(engine: string, server: string, name: string, current: URLSearchParams): string {
  return areaHref(engine, server, "storage", current, { hash: databaseDetailId(name) });
}

/**
 * Another server's page, keeping the range, as a replica named in a list leads to it.
 *
 * @param engine - The engine.
 * @param server - The other server.
 * @param current - The address's query parameters now.
 * @returns The address.
 */
export function otherServerHref(engine: string, server: string, current: URLSearchParams): string {
  return carryTime(serverPath(engine, server), current);
}

/** Props for {@link HashTarget}. */
export interface HashTargetProps {
  /** The part's ID, which an address's hash names. */
  id: string;
  /** What the part shows, as a database's name. */
  children: ReactNode;
}

/**
 * A part of a row that an address's hash scrolls to and pulses (VEY-83), as a database's name in its list when a
 * finding or a bar leads to it. It takes no focus, since the row's own link is the one stop of the keyboard.
 */
export function HashTarget({ id, children }: HashTargetProps) {
  const part = useRef<HTMLSpanElement>(null);

  useHashPulse(id, part, true);

  return (
    <span id={id} ref={part} className="db-hash-target">
      {children}
    </span>
  );
}

/**
 * Opens a folded part, as a database's details, when the address's hash names it, before {@link useHashPulse} scrolls
 * to it, so the link shows what it promised rather than a closed summary.
 *
 * @param id - The part's ID.
 * @param part - The part.
 */
export function useOpenOnHash(id: string, part: RefObject<HTMLDetailsElement | null>): void {
  const location = useLocation();
  const asked = location.hash === `#${id}`;

  useEffect(() => {
    if (asked) {
      // Set as the attribute: React does not hold the folded state, which the person toggles.
      part.current?.setAttribute("open", "");
    }
  }, [asked, part, location.key]);
}
