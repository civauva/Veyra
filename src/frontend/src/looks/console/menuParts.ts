import type { AlertCounts } from "../../app/alertCounts";
import type { NavItemGroup } from "../../app/look";
import type { RouteId } from "../../app/routes";
import type { BlockHealth, Session, ThingCounts } from "../../api/types";
import { readThingId, thingPath, type ThingKind, type ThingRef } from "../../things/thingId";
import { usePinStates } from "../../things/usePinStates";
import type { ConsoleIconName } from "./ConsoleIcon";

/** Which count of the Inventory each kind's entry shows, in Console's sidebar and City's bar (ADR 0058). */
export const kindCounts: Partial<Record<RouteId, keyof ThingCounts>> = {
  services: "services",
  databases: "databases",
  hosts: "hosts",
  containers: "containers",
  jobs: "jobs",
  uptime: "checks",
};

/** Each pinned kind's picture. */
export const pinIcons: Record<ThingKind, ConsoleIconName> = {
  service: "services",
  host: "hosts",
  database: "database",
  container: "container",
  job: "jobs",
  check: "activity",
};

/** The dot and the word of each health, for a pin's state. */
export const healthMarks: Record<BlockHealth, { dot: string; word: string }> = {
  Critical: { dot: "cn-dot bad", word: "critical" },
  Warning: { dot: "cn-dot warn", word: "warning" },
  Ok: { dot: "cn-dot ok", word: "healthy" },
  Unknown: { dot: "cn-dot", word: "no state" },
};

/** A pinned thing, read from its id, with its page. */
export interface Pin {
  /** Its id, `kind:environment:name`. */
  id: string;
  /** The thing. */
  thing: ThingRef;
  /** Its page. */
  path: string;
}

/**
 * The things a person pinned (ADR 0058), with each one's state, read again as the open alerts change.
 *
 * @param session - The person, whose pins the session carries.
 * @param counts - The open alerts; their change reads the states again.
 * @returns The pins in the order pinned, leaving out ids the menu cannot read, and their states by id.
 */
export function usePins(
  session: Session,
  counts: AlertCounts | null,
): { pins: Pin[]; states: Map<string, BlockHealth> } {
  const pins = (session.pins ?? []).flatMap((id): Pin[] => {
    const thing = readThingId(id);

    return thing ? [{ id, thing, path: thingPath(thing) }] : [];
  });
  const states = usePinStates(
    pins.map((pin) => pin.id),
    counts?.words ?? "",
  );

  return { pins, states };
}

/**
 * Whether an address is a screen's or under it.
 *
 * @param pathname - The address.
 * @param path - The screen's path, without parameters.
 * @returns For the home, only the home itself.
 */
export function isUnder(pathname: string, path: string): boolean {
  return path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(`${path}/`);
}

/**
 * Which entry the open screen marks (ADR 0058): a pinned thing when its page is open, rather than its kind; else the
 * entry whose own screen or section holds the address, the longest path winning, so a thing's page marks its kind.
 *
 * @param pathname - The address.
 * @param groups - The person's menu.
 * @param pins - The pinned things.
 * @returns `pin:<id>` for a pin, a route id for an entry, or null for none.
 */
export function currentEntry(pathname: string, groups: NavItemGroup[], pins: Pin[]): string | null {
  const pin = pins.find((one) => !one.path.includes("?") && isUnder(pathname, one.path));

  if (pin) {
    return `pin:${pin.id}`;
  }

  let best: { id: string; length: number } | null = null;

  for (const item of groups.flatMap((group) => group.items)) {
    for (const route of [item.route, ...item.section]) {
      if (!route.path.includes(":") && isUnder(pathname, route.path) && route.path.length > (best?.length ?? -1)) {
        best = { id: item.route.id, length: route.path.length };
      }
    }
  }

  return best?.id ?? null;
}
