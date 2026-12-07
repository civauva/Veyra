import { describe, expect, it } from "vitest";

import type { HomeAlert } from "../api/types";
import { badgesOf, cityBounds, floorHeight, nodeOfAlert, project, tileHeight, tileWidth } from "./iso";
import { shopCity } from "./testCity";

function alert(n: number | null, block: string, severity: HomeAlert["severity"] = "Critical"): HomeAlert {
  return { n, block, severity } as HomeAlert;
}

describe("iso", () => {
  it("project_GroundTiles_RunDownTheDiagonals", () => {
    expect(project(0, 0)).toEqual({ x: 0, y: 0 });
    expect(project(1, 0)).toEqual({ x: tileWidth / 2, y: tileHeight / 2 });
    expect(project(0, 1)).toEqual({ x: -tileWidth / 2, y: tileHeight / 2 });
  });

  it("nodeOfAlert_ServiceOrDatabaseBlock_IsItsNodeId", () => {
    expect(nodeOfAlert(alert(1, "service:production/payments-gateway"))).toBe("service:production:payments-gateway");
    expect(nodeOfAlert(alert(1, "database:production/microsoft.sql_server sql-01"))).toBe(
      "database:production:microsoft.sql_server sql-01",
    );
    expect(nodeOfAlert(alert(1, "check:/checkout.example.com"))).toBe("check::checkout.example.com");
  });

  it("badgesOf_OpenAlerts_NumberTheirBuildingsWithTheWorstFirst", () => {
    const badges = badgesOf([
      alert(2, "service:production/orders-api", "Warning"),
      alert(1, "service:production/orders-api", "Critical"),
      alert(3, "host:production/web-02", "Critical"),
      alert(null, "service:production/storefront-api", "Critical"),
    ]);

    expect(badges.get("service:production:orders-api")).toEqual({ n: 1, severity: "Critical" });
    expect(badges.has("service:production:storefront-api")).toBe(false);
    expect(badges.get("host:web-02")).toEqual({ n: 3, severity: "Critical" });
  });

  it("cityBounds_City_HoldsEveryPlotTheUsersAndTheTallestBuilding", () => {
    const bounds = cityBounds(shopCity);
    const tallest = Math.max(...shopCity.buildings.map((building) => building.floors));

    expect(bounds.width).toBeGreaterThan((shopCity.width + shopCity.depth) * (tileWidth / 2));
    expect(bounds.height).toBeGreaterThan(((shopCity.width + shopCity.depth) * tileHeight) / 2 + tallest * floorHeight);
    expect(bounds.x).toBeLessThan(project(0, shopCity.depth).x);
  });
});
