import type { ComponentType } from "react";

import type { LookId } from "../api/looks";
import type { Session } from "../api/types";
import { mayReach, type AccessHolder } from "../session/access";
import { routeById, type AppRoute, type RouteId } from "./routes";

/** One entry of a look's menu: a route, optionally under the look's own name for it. */
export interface NavEntry {
  /** The route it leads to. */
  route: RouteId;
  /** The look's name for it, such as "Overview" for the home; the route's title when left out. */
  label?: string;
  /**
   * The screens filed under the entry, in the order of their tabs, such as Settings' admin screens (ADR 0058). The
   * entry is marked while any of them is open, and leads to the first the person may open when its own route is not.
   */
  section?: RouteId[];
  /** Whether the section's screens draw their own tabs, as Explore's carry counts (ADR 0058), so the shell draws none. */
  ownTabs?: boolean;
}

/** A group of a look's menu, such as Observe or Admin. */
export interface NavGroup {
  /** Its heading, or null for a group without one. */
  title: string | null;
  /** Its entries, in order. */
  entries: NavEntry[];
  /** The route the heading's "All" link opens, such as every thing of the Inventory (ADR 0058). */
  all?: RouteId;
  /** Whether the group holds the person's pins, which the shell draws from the session rather than from routes. */
  pinned?: boolean;
}

/**
 * A look: one way to show the whole app (ADR 0021). It arranges what the features offer and never fetches or works
 * out data itself. Screens a look does not list in `screens` are the registry's own.
 */
export interface Look {
  /** Its stable name. */
  id: LookId;
  /** Its name on screen. */
  name: string;
  /** The frame around every screen: menu, bars, and whatever it paints. It gives each screen the shell context. */
  Shell: ComponentType<{ session: Session }>;
  /** Its menu, as groups of routes. */
  nav: NavGroup[];
  /** Its home, and its own layout of any other screen. */
  screens: { home: ComponentType } & Partial<Record<RouteId, ComponentType>>;
}

/** A menu entry ready to draw. */
export interface NavItem {
  /** The route it leads to: its own, or the first of its section the person may open. */
  route: AppRoute;
  /** What it says. */
  label: string;
  /** The screens of its section the person may open, in order; empty for an entry without one. */
  section: AppRoute[];
  /** Whether the section's screens draw their own tabs, so the shell draws none. */
  ownTabs?: boolean;
}

/** A menu group ready to draw. */
export interface NavItemGroup {
  /** Its heading, or null for a group without one. */
  title: string | null;
  /** Its entries the person may open. */
  items: NavItem[];
  /** The heading's "All" link, when the person may open it. */
  all?: AppRoute;
  /** Whether the group holds the person's pins. */
  pinned: boolean;
}

/**
 * Whether a person may open a route: whether their teams open its area (ADR 0047), or, from a server older than teams,
 * whether their role does. Routes without an area, such as the person's own account, are open to everyone signed in.
 *
 * @param route - The route.
 * @param session - The signed-in person: their role, whether they may read the audit trail, and their access.
 * @returns True when they may open it.
 */
export function mayOpen(route: AppRoute, session: AccessHolder): boolean {
  return route.area === undefined || mayReach(session, route.area);
}

/**
 * A look's menu for a person: the routes their areas open, under the look's labels, without groups left empty. An
 * entry with a section leads to the first of its screens they may open, and is left out when they may open none.
 * The pins' group stays while anything else does, since its entries come from the session, not from here.
 *
 * @param look - The look, of which only its menu is read.
 * @param session - The signed-in person: their role, whether they may read the audit trail, and their access.
 * @returns The groups to draw.
 */
export function navFor(look: Pick<Look, "nav">, session: AccessHolder): NavItemGroup[] {
  const groups = look.nav.map((group) => {
    const all = group.all === undefined ? undefined : routeById(group.all);

    return {
      title: group.title,
      items: group.entries.flatMap((entry) => itemFor(entry, session)),
      all: all && mayOpen(all, session) ? all : undefined,
      pinned: group.pinned ?? false,
    };
  });
  const anything = groups.some((group) => group.items.length > 0);

  return groups.filter((group) => group.items.length > 0 || (group.pinned && anything));
}

/**
 * A menu entry ready to draw, or nothing when the person may open none of its screens.
 *
 * @param entry - The entry.
 * @param session - The signed-in person.
 * @returns The entry, or an empty list.
 */
function itemFor(entry: NavEntry, session: AccessHolder): NavItem[] {
  const own = routeById(entry.route);
  const section = (entry.section ?? []).map(routeById).filter((route) => mayOpen(route, session));
  const route = mayOpen(own, session) ? own : section[0];

  return route ? [{ route, label: entry.label ?? own.title, section, ownTabs: entry.ownTabs ?? false }] : [];
}

/**
 * What a look calls a route: its menu's name for it, such as "Overview" for the home, or else the route's title.
 *
 * @param look - The look, of which only its menu is read.
 * @param route - The route.
 * @returns Its name.
 */
export function titleIn(look: Pick<Look, "nav">, route: AppRoute): string {
  const entry = look.nav.flatMap((group) => group.entries).find((each) => each.route === route.id && each.label);

  return entry?.label ?? route.title;
}

/**
 * The screen a look shows for a route: its own when it has one, otherwise the registry's.
 *
 * @param look - The look.
 * @param route - The route.
 * @returns The screen.
 */
export function screenOf(look: Look, route: AppRoute): ComponentType {
  const screen = look.screens[route.id] ?? route.screen;

  if (!screen) {
    throw new Error(`The ${look.id} look has no screen for ${route.id}.`);
  }

  return screen;
}
