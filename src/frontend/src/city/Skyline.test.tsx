import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { Skyline } from "./Skyline";
import { shopCity } from "./testCity";

function renderAt(path: string, city = shopCity) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Skyline city={city} />
    </MemoryRouter>,
  );
}

describe("Skyline", () => {
  it("Skyline_City_SaysHowManyBurnGlowAndAreCalm_AndLeadsToTheCityKeepingTheRange", () => {
    renderAt("/logs?range=24h");

    const link = screen.getByRole("link", { name: /^The city: 2 on fire · 2 glowing · \d+ calm\. Open the city\.$/ });
    expect(link).toHaveAttribute("href", "/?range=24h");
  });

  it("Skyline_City_DrawsEachBuildingInsideTheLimitsWithItsState", () => {
    const { container } = renderAt("/logs");

    const inside = shopCity.buildings.filter((building) => building.district !== "outside");
    expect(container.querySelectorAll(".skyline-building")).toHaveLength(inside.length);
    expect(container.querySelectorAll(".skyline-building.warning")).toHaveLength(
      shopCity.model.nodes.filter((node) => node.kind !== "external" && node.state === "critical").length,
    );
  });

  it("Skyline_Ghost_IsLeftOut", () => {
    const [first] = shopCity.buildings;

    if (!first) {
      throw new Error("The shop city has buildings.");
    }

    const ghost = { ...first, nodeId: "service:production:gone", ghost: true };
    const { container } = renderAt("/logs", { ...shopCity, buildings: [...shopCity.buildings, ghost] });

    expect(container.querySelectorAll(".skyline-building")).toHaveLength(
      shopCity.buildings.filter((building) => building.district !== "outside").length,
    );
  });

  it("Skyline_NotReadYet_HoldsItsPlaceAndSaysSo", () => {
    render(
      <MemoryRouter>
        <Skyline city={null} />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "The city: The city is being read. Open the city." })).toBeVisible();
  });
});
