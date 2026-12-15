import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { City } from "../api/types";
import { CityMap, type CityMapProps } from "./CityMap";
import { shopCity } from "./testCity";

function renderCity(props: Partial<CityMapProps> = {}, city: City = shopCity) {
  const onSelect = vi.fn();
  const onTip = vi.fn();
  const view = render(
    <CityMap
      city={city}
      zoom={1}
      badges={new Map()}
      selected={null}
      advanced={false}
      onSelect={onSelect}
      onTip={onTip}
      {...props}
    />,
  );

  return { ...view, onSelect, onTip };
}

describe("CityMap", () => {
  it("CityMap_City_NamesItsCountsAndMakesEveryBuildingAButton", () => {
    renderCity();

    const city = screen.getByRole("group", { name: /^The city by system: 2 on fire, 2 glowing, \d+ calm$/ });
    expect(within(city).getAllByRole("button")).toHaveLength(shopCity.buildings.length);
    expect(
      within(city).getByRole("button", { name: "orders-api, Service, on fire, 84 calls per second" }),
    ).toBeVisible();
  });

  it("CityMap_SilentBuilding_IsDarkAndSaysItStoppedReporting", () => {
    // A building whose block stopped reporting is drawn dark, its windows out (VEY-249).
    const city: City = {
      ...shopCity,
      model: {
        ...shopCity.model,
        nodes: shopCity.model.nodes.map((node) =>
          node.name === "orders-api" ? { ...node, silentSince: "2026-12-15T10:40:00Z" } : node,
        ),
      },
    };

    renderCity({}, city);

    const building = screen.getByRole("button", { name: /^orders-api, Service, dark: it stopped reporting/ });
    expect(building).toHaveClass("silent");
  });

  it("CityMap_Building_ClickedOrPressed_OpensItsDrawer", async () => {
    const { onSelect } = renderCity();

    await userEvent.click(screen.getByRole("button", { name: /^orders-api,/ }));
    screen.getByRole("button", { name: /^shop-web,/ }).focus();
    await userEvent.keyboard("{Enter}");

    expect(onSelect.mock.calls).toEqual([["service:production:orders-api"], ["service:production:shop-web"]]);
  });

  it("CityMap_Building_UnderThePointerOrFocused_SaysItsValues", () => {
    const { onTip } = renderCity();
    const orders = screen.getByRole("button", { name: /^orders-api,/ });

    fireEvent.pointerMove(orders, { clientX: 120, clientY: 80 });
    expect(onTip).toHaveBeenLastCalledWith(
      expect.objectContaining({ at: { x: 120, y: 80 }, node: expect.objectContaining({ name: "orders-api" }) }),
    );

    fireEvent.pointerLeave(orders);
    expect(onTip).toHaveBeenLastCalledWith(null);

    fireEvent.focus(screen.getByRole("button", { name: /^shop-web,/ }));
    expect(onTip).toHaveBeenLastCalledWith(
      expect.objectContaining({ node: expect.objectContaining({ name: "shop-web" }) }),
    );
  });

  it("CityMap_Badges_StandOnTheirBuildingsAndHosts", () => {
    const { container } = renderCity({
      badges: new Map([
        ["service:production:orders-api", { n: 1, severity: "Critical" }],
        ["external:production:api.stripe.com", { n: 2, severity: "Warning" }],
      ]),
    });

    const badges = [...container.querySelectorAll(".cm-badge")];
    expect(badges.map((badge) => badge.textContent)).toEqual(expect.arrayContaining(["1", "2"]));
    expect(container.querySelector(".cm-badge.critical")?.textContent).toBe("1");
  });

  it("CityMap_SelectedBuilding_IsPressedAndNamed", () => {
    renderCity({ selected: "service:production:orders-api" });

    expect(screen.getByRole("button", { name: /^orders-api,/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByText("orders-api")).not.toHaveLength(0);
  });

  it("CityMap_Ghost_SaysItWasNotSeen", () => {
    const [first] = shopCity.buildings;

    if (!first) {
      throw new Error("The shop city has buildings.");
    }

    renderCity(
      {},
      {
        ...shopCity,
        buildings: [
          ...shopCity.buildings,
          { ...first, nodeId: "service:production:old", name: "old", ghost: true, lot: 20 },
        ],
      },
    );

    expect(screen.getByRole("button", { name: "old, not seen in this range" })).toBeVisible();
  });

  it("CityMap_PathAndStreets_AreDrawn", () => {
    const { container } = renderCity(
      { advanced: true },
      {
        ...shopCity,
        pathRoute: [
          { x: 1.5, y: -1.5 },
          { x: 1.5, y: 1.5 },
        ],
        streets: [
          {
            id: "street:none->outside",
            kind: "street",
            from: "none",
            to: "outside",
            edges: ["a->b"],
            callsPerSecond: 96,
            errorRatio: 0.057,
            health: "failing",
            route: [
              { x: 3.5, y: 6 },
              { x: 8.5, y: 6 },
            ],
          },
        ],
      },
    );

    expect(container.querySelector(".cm-path-line")).not.toBeNull();
    expect(container.querySelector(".cm-street.failing")).not.toBeNull();
    expect(container.querySelector(".cm-rate.failing")?.textContent).toBe("96/s 5.7%");
  });

  it("CityMap_PinnedBuilding_IsMarkedAndSaysSo", () => {
    const pinned = shopCity.buildings.map((building) =>
      building.name === "orders-api" ? { ...building, pinned: true } : building,
    );
    const { container } = renderCity({}, { ...shopCity, buildings: pinned });

    expect(screen.getByRole("button", { name: /^orders-api, .*, pinned to its lot$/ })).toBeVisible();
    expect(container.querySelectorAll(".cm-pin")).toHaveLength(1);
  });
});
