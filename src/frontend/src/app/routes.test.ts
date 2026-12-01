import { describe, expect, it } from "vitest";

import { mayOpen, navFor, screenOf } from "./look";
import { looks } from "./looks";
import { routeById, routes } from "./routes";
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
    const placed = look.nav.flatMap((group) => group.entries.map((entry) => entry.route));
    const menu = routes.filter((route) => route.place === "menu").map((route) => route.id);

    expect([...placed].sort()).toEqual([...menu].sort());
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
    const shown = groups.flatMap((group) => group.items.map((item) => item.route.id));

    expect(groups.every((group) => group.items.length > 0)).toBe(true);
    expect(shown.some((id) => adminOnly.has(id))).toBe(false);
  });

  it("navFor_PersonWithFewAreas_ListsOnlyTheirAreas", () => {
    const shown = navFor(look, sessionWith("Viewer", supportAccess)).flatMap((group) =>
      group.items.map((item) => item.route.id),
    );

    expect([...shown].sort()).toEqual(["alerts", "home", "incidents", "issues", "logs"]);
  });

  it("navFor_PersonInNoTeam_HasNoMenu", () => {
    const nothing = { ...supportAccess, areas: {}, teams: [] };

    expect(navFor(look, sessionWith("Editor", nothing))).toEqual([]);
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
          "Logs /logs",
          "Traces /traces",
          "Metrics /metrics",
          "Services /resources/services",
          "Hosts /resources/hosts",
          "Databases /resources/databases",
          "Jobs /jobs",
          "Uptime checks /uptime",
          "Incidents /incidents",
          "Issues /issues",
          "Alerts /alerts",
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
});
