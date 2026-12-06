import { describe, expect, it } from "vitest";

import { cameFrom, fromMenu, nameWay, noWay, openedFromMenu, stepWay, wayLabel, type WayState } from "./wayBack";

/** A history walked through the given pages, each named as its path's last part. */
function walked(...paths: string[]): WayState {
  return paths.reduce((state, path, index) => {
    const key = `k${index}`;

    return nameWay(
      stepWay(state, key, path, "PUSH"),
      key,
      path.split("?")[0]?.split("/").filter(Boolean).pop() ?? "Overview",
    );
  }, noWay);
}

describe("stepWay", () => {
  it("drops what lay ahead when a new page opens after going back", () => {
    let state = walked("/logs", "/traces", "/metrics");
    state = stepWay(state, "k1", "/traces", "POP");
    state = stepWay(state, "k9", "/issues", "PUSH");

    expect(state.order).toEqual(["k0", "k1", "k9"]);
    expect(state.index).toBe(2);
    expect(state.entries.k2).toBeUndefined();
  });

  it("puts a replaced page in its entry's place, keeping the page before it", () => {
    let state = walked("/logs", "/runtime");
    state = stepWay(state, "k5", "/hosts", "REPLACE");

    expect(state.order).toEqual(["k0", "k5"]);
    expect(state.entries.k5).toEqual({ path: "/hosts", label: null });
  });

  it("moves back and forward to entries already seen, keeping their names", () => {
    let state = walked("/logs", "/traces");
    state = stepWay(state, "k0", "/logs?level=error", "POP");

    expect(state.index).toBe(0);
    expect(state.entries.k0).toEqual({ path: "/logs?level=error", label: "logs" });
  });
});

describe("nameWay", () => {
  it("lets the screen's trail name a page over the menu's name, and not the other way round", () => {
    let state = stepWay(noWay, "a", "/services/payments-gateway", "PUSH");
    state = nameWay(state, "a", "payments-gateway");
    state = nameWay(state, "a", "Services", true);

    expect(state.entries.a?.label).toBe("payments-gateway");
  });
});

describe("cameFrom", () => {
  it("is the page before, as it was left", () => {
    const state = walked("/logs?level=error", "/services/payments-gateway");

    expect(cameFrom(state, "/services/payments-gateway", ["/services"])).toEqual({
      path: "/logs?level=error",
      label: "logs",
      steps: 1,
    });
  });

  it("is none on a page opened from outside Veyra", () => {
    expect(cameFrom(walked("/services/payments-gateway"), "/services/payments-gateway", ["/services"])).toBeNull();
  });

  it("is none when the trail itself leads there", () => {
    const state = walked("/services", "/services/payments-gateway");

    expect(cameFrom(state, "/services/payments-gateway", ["/services"])).toBeNull();
  });

  it("is none from another area of the same thing, which its strip leads to", () => {
    const state = walked("/services/payments-gateway/routes", "/services/payments-gateway/errors");

    expect(
      cameFrom(state, "/services/payments-gateway/errors", ["/services", "/services/payments-gateway"]),
    ).toBeNull();
    expect(cameFrom(walked("/hosts/web-01/disks", "/hosts/web-01"), "/hosts/web-01", ["/hosts"])).toBeNull();
  });

  it("reaches past the thing's own areas and views to where the person came from", () => {
    const state = walked(
      "/inventory?kind=service",
      "/services/payments-gateway/routes",
      "/services/payments-gateway",
      "/services/payments-gateway/runtime?range=7d",
    );

    expect(cameFrom(state, "/services/payments-gateway/runtime", ["/services", "/services/payments-gateway"])).toEqual({
      path: "/inventory?kind=service",
      label: "inventory",
      steps: 3,
    });
  });

  it("is none for a page no screen named", () => {
    const state = stepWay(walked("/logs"), "x", "/services/a", "PUSH");
    const unnamed = { ...state, entries: { ...state.entries, k0: { path: "/logs", label: null } } };

    expect(cameFrom(unnamed, "/services/a", ["/services"])).toBeNull();
  });
});

describe("wayLabel", () => {
  it("names a screen by its last step, after its thing below a list", () => {
    expect(wayLabel(["Logs"])).toBe("Logs");
    expect(wayLabel(["Services", "payments-gateway"])).toBe("payments-gateway");
    expect(wayLabel(["Services", "payments-gateway", "Routes"])).toBe("payments-gateway: Routes");
    expect(wayLabel(["Databases", null, "Waits"])).toBe("Waits");
    expect(wayLabel(["Metrics", null])).toBeNull();
  });
});

describe("openedFromMenu", () => {
  it("knows an entry the main menu opened from any other", () => {
    expect(openedFromMenu(fromMenu)).toBe(true);
    expect(openedFromMenu({ way: "menu" })).toBe(true);
    expect(openedFromMenu(null)).toBe(false);
    expect(openedFromMenu(undefined)).toBe(false);
    expect(openedFromMenu("menu")).toBe(false);
    expect(openedFromMenu({ way: "link" })).toBe(false);
  });
});
