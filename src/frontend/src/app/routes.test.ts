import { describe, expect, it } from "vitest";

import { mayOpen, navFor, screenOf, type NavGroup, type NavItemGroup } from "./look";
import { looks } from "./looks";
import { routeById, routes, type RouteId } from "./routes";
import type { Role } from "../api/types";
import { adminAccess, sessionWith, supportAccess } from "../users/testAccess";

/** A person of a server older than teams, whose role alone decides (ADR 0008). */
function byRole(role: Role, mayReadAudit = false) {
  return { role, mayReadAudit };
}

/** The routes that only Admins opened before teams. */
const adminOnly = new Set([
  "integrations",
  "integration-new",
  "integration",
  "keys",
  "users",
  "team",
  "person",
  "notifications",
  "settings",
]);

const lookList = Object.values(looks);

/** Every route a menu places: each entry's own, the routes of its section, and a group's "All" link. */
function placedRoutes(nav: NavGroup[]): RouteId[] {
  return nav.flatMap((group) => [
    ...(group.all ? [group.all] : []),
    ...group.entries.flatMap((entry) => [...new Set([entry.route, ...(entry.section ?? [])])]),
  ]);
}

/** Every route a person's menu reaches: each item's, and the routes of its section. */
function shownRoutes(groups: NavItemGroup[]): RouteId[] {
  return [
    ...new Set(
      groups.flatMap((group) => group.items.flatMap((item) => [item.route.id, ...item.section.map((one) => one.id)])),
    ),
  ];
}

/** Whether a screen loads its code only when first opened, as React.lazy makes it (VEY-119). */
function loadsWhenOpened(screen: unknown): boolean {
  return (screen as { $$typeof?: symbol } | undefined)?.$$typeof === Symbol.for("react.lazy");
}

describe("routes", () => {
  it("routes_EveryIdAndPath_IsUnique", () => {
    expect(new Set(routes.map((route) => route.id)).size).toBe(routes.length);
    expect(new Set(routes.map((route) => route.path)).size).toBe(routes.length);
  });

  it("routes_OnlyTheHome_LeavesItsScreenToTheLook", () => {
    expect(routes.filter((route) => !route.screen).map((route) => route.id)).toEqual(["home"]);
  });
});

describe.each(lookList.map((look) => [look.id, look] as const))("the %s look", (_id, look) => {
  it("nav_EveryMenuRoute_AppearsExactlyOnce", () => {
    const placed = placedRoutes(look.nav);
    const menu = routes.filter((route) => route.place === "menu").map((route) => route.id);

    expect(placed.filter((id) => routeById(id).place === "menu").sort()).toEqual([...menu].sort());
  });

  it("nav_EveryPlacedRoute_IsAMenuOrALookRoute", () => {
    // A look may also place the routes only some looks list, such as Console's Inventory (ADR 0058); never a detail.
    const placed = placedRoutes(look.nav);

    expect(placed.filter((id) => !["menu", "look"].includes(routeById(id).place))).toEqual([]);
    expect(new Set(placed).size).toBe(placed.length);
  });

  it("screenOf_EveryRoute_ResolvesToAScreen", () => {
    for (const route of routes) {
      const screen = screenOf(look, route);

      expect(typeof screen === "function" || loadsWhenOpened(screen), route.id).toBe(true);
    }
  });

  it("screenOf_EveryScreenButTheHome_LoadsWhenFirstOpened", () => {
    // The first load carries the shell and the home only; every other screen comes when it is opened (VEY-119).
    const eager = routes
      .filter((route) => route.id !== "home" && !loadsWhenOpened(screenOf(look, route)))
      .map((route) => route.id);

    expect(eager).toEqual([]);
    expect(loadsWhenOpened(look.screens.home)).toBe(false);
  });

  it("navFor_ViewerWithoutAccess_LeavesOutAdminRoutesAndEmptyGroups", () => {
    const groups = navFor(look, byRole("Viewer"));
    const shown = shownRoutes(groups);

    expect(groups.every((group) => group.items.length > 0 || group.pinned)).toBe(true);
    expect(shown.some((id) => adminOnly.has(id))).toBe(false);
  });

  it("navFor_PersonWithFewAreas_ListsOnlyTheirAreas", () => {
    const shown = shownRoutes(navFor(look, sessionWith("Viewer", supportAccess)));

    expect([...shown].sort()).toEqual(["advice", "alerts", "home", "incidents", "issues", "logs"]);
  });

  it("navFor_PersonInNoTeam_HasNoMenu", () => {
    const nothing = { ...supportAccess, areas: {}, teams: [] };

    expect(navFor(look, sessionWith("Editor", nothing))).toEqual([]);
  });
});

describe("the Console look's menu", () => {
  /** A menu as text: each group's heading, its "All" link, whether it holds the pins, and its entries. */
  function drawn(groups: NavItemGroup[]) {
    return groups.map((group) => ({
      title: group.title,
      all: group.all?.path ?? null,
      pinned: group.pinned,
      items: group.items.map((item) => `${item.label} ${item.route.path}`),
    }));
  }

  it("navFor_Admin_ListsOverviewInventoryMapsPinnedExploreAndSettings", () => {
    // ADR 0058: flat, one heading for the kinds, the pins, then Explore and Settings.
    expect(drawn(navFor(looks.console, byRole("Admin")))).toEqual([
      { title: null, all: null, pinned: false, items: ["Overview /"] },
      {
        title: "Inventory",
        all: "/inventory",
        pinned: false,
        items: [
          "Services /services",
          "Front ends /front-ends",
          "Databases /databases",
          "Hosts /hosts",
          "Containers /containers",
          "Jobs /jobs",
          "Checks /checks",
        ],
      },
      { title: "Maps", all: null, pinned: false, items: ["Dependency map /dependencies", "Topology /topology"] },
      { title: "Pinned", all: null, pinned: true, items: [] },
      { title: null, all: null, pinned: false, items: ["Explore /explore/logs", "Settings /settings"] },
    ]);
  });

  it("navFor_Admin_FilesTheListsAndAdminScreensUnderTheirEntries", () => {
    const sections = Object.fromEntries(
      navFor(looks.console, byRole("Admin"))
        .flatMap((group) => group.items)
        .map((item) => [item.label, item.section.map((route) => route.id)]),
    );

    expect(sections.Overview).toEqual(["incidents", "alerts", "issues", "advice"]);
    expect(sections.Explore).toEqual(["logs", "traces", "metrics"]);
    expect(sections.Settings).toEqual(["settings", "integrations", "keys", "users", "notifications", "audit"]);
  });

  it("navFor_ViewerWhoMayReadTheAuditTrail_LeadsSettingsToTheAuditTrail", () => {
    const settings = navFor(looks.console, byRole("Viewer", true))
      .flatMap((group) => group.items)
      .find((item) => item.label === "Settings");

    expect(settings?.route.path).toBe("/audit");
    expect(settings?.section.map((route) => route.id)).toEqual(["audit"]);
  });
});

describe("the Forecast look's menu", () => {
  it("navFor_Admin_ListsTheScreensThenAdmin", () => {
    const groups = navFor(looks.forecast, byRole("Admin")).map((group) => ({
      title: group.title,
      items: group.items.map((item) => `${item.label} ${item.route.path}`),
    }));

    expect(groups).toEqual([
      {
        title: null,
        items: [
          "Home /",
          "Logs /explore/logs",
          "Traces /explore/traces",
          "Metrics /explore/metrics",
          "Services /services",
          "Front ends /front-ends",
          "Hosts /hosts",
          "Databases /databases",
          "Jobs /jobs",
          "Uptime checks /checks",
          "Dependency map /dependencies",
          "Topology /topology",
          "Incidents /incidents",
          "Issues /issues",
          "Alerts /alerts",
          "Advice /advice",
        ],
      },
      {
        title: "Admin",
        items: [
          "Integrations /integrations",
          "Ingestion keys /keys",
          "Users /users",
          "Audit trail /audit",
          "Notifications /notifications",
          "Settings /settings",
        ],
      },
    ]);
  });

  it("navFor_AdminWithAccess_ListsTheSameAsWithoutIt", () => {
    expect(navFor(looks.forecast, sessionWith("Admin", adminAccess))).toEqual(navFor(looks.forecast, byRole("Admin")));
  });

  it("navFor_EditorWithoutAccess_HasNoAdminGroup", () => {
    expect(navFor(looks.forecast, byRole("Editor")).map((group) => group.title)).toEqual([null]);
  });

  it("navFor_ViewerWhoMayReadTheAuditTrail_GetsOnlyTheAuditTrailOfAdmin", () => {
    const admin = navFor(looks.forecast, byRole("Viewer", true)).find((group) => group.title === "Admin");

    expect(admin?.items.map((item) => item.route.path)).toEqual(["/audit"]);
    expect(mayOpen(routeById("audit"), byRole("Editor"))).toBe(false);
    expect(mayOpen(routeById("audit"), byRole("Admin"))).toBe(true);
    expect(mayOpen(routeById("settings"), byRole("Viewer", true))).toBe(false);
  });

  it("navFor_TeamThatOpensUsersAndSettingsToView_ListsThemForAViewer", () => {
    const access = { ...supportAccess, areas: { users: "view" as const, settings: "view" as const } };
    const admin = navFor(looks.forecast, sessionWith("Viewer", access)).find((group) => group.title === "Admin");

    expect(admin?.items.map((item) => item.route.path)).toEqual(["/keys", "/users", "/notifications", "/settings"]);
  });
});

describe("mayOpen", () => {
  it("mayOpen_DetailRoutes_FollowTheirArea", () => {
    const session = sessionWith("Viewer", supportAccess);

    expect(mayOpen(routeById("alert"), session)).toBe(true);
    expect(mayOpen(routeById("trace"), session)).toBe(false);
    expect(mayOpen(routeById("team"), session)).toBe(false);
    expect(mayOpen(routeById("account"), session)).toBe(true);
  });

  it("mayOpen_ARoutesPage_FollowsItsService", () => {
    // A route is an item of its service's Routes area (ADR 0058), so whoever opens the service opens its routes.
    for (const access of [supportAccess, adminAccess]) {
      const session = sessionWith("Viewer", access);

      expect(mayOpen(routeById("service-route"), session)).toBe(mayOpen(routeById("service"), session));
    }

    expect(routeById("service-route").path).toBe("/services/:service/routes/:route");
  });
});
