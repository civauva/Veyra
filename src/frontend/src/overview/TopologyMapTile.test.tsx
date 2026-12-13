import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { productionMap, productionView, summaryOf, viewOf } from "../topomaps/testTopologyMaps";
import { TopologyMapTile } from "./TopologyMapTile";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { topologyMaps: vi.fn(), topologyMap: vi.fn() } };
});

const payments = { ...productionMap, id: "payments", name: "Payments", zones: [], blocks: [], lines: [] };

/** Where the tile led. */
function Where() {
  const location = useLocation();

  return <p data-testid="where">{location.pathname + location.search}</p>;
}

function renderTile() {
  return render(
    <MemoryRouter initialEntries={["/?range=1h"]}>
      <Routes>
        <Route path="/" element={<TopologyMapTile />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.topologyMaps).mockResolvedValue([summaryOf(productionMap), summaryOf(payments)]);
  vi.mocked(api.topologyMap).mockImplementation((id) =>
    Promise.resolve(id === "payments" ? viewOf(payments) : productionView),
  );
});

describe("TopologyMapTile", () => {
  it("TopologyMapTile_Maps_DrawsTheFirstAndOpensABlockOnItsPage", async () => {
    const user = userEvent.setup();
    renderTile();

    const block = await screen.findByRole("button", { name: /^orders-api,/ });
    await user.click(block);

    expect(screen.getByTestId("where").textContent).toMatch(
      new RegExp(`^/topology/${productionMap.id}\\?block=[^&]+&range=1h$`),
    );
  });

  it("TopologyMapTile_Map_KeepsToTheTilesHeightNotThePages", async () => {
    renderTile();

    const canvas = await screen.findByLabelText("Topology map canvas");
    // The Topology page's height rule would let the map grow past a tile with a height (ADR 0050), which cuts it off.
    expect(canvas.closest(".zc")).not.toHaveClass("tm-zoom");
  });

  it("TopologyMapTile_MapChosen_IsRememberedInThisBrowser", async () => {
    const user = userEvent.setup();
    renderTile();

    await user.selectOptions(await screen.findByRole("combobox", { name: "Which topology map" }), "Payments");

    expect(localStorage.getItem("veyra.overview.topologyMap")).toBe("payments");
    expect(vi.mocked(api.topologyMap)).toHaveBeenLastCalledWith("payments", expect.anything(), expect.anything());
  });

  it("TopologyMapTile_NoMap_LeadsToWhereOneIsMade", async () => {
    vi.mocked(api.topologyMaps).mockResolvedValue([]);
    renderTile();

    expect(await screen.findByText(/No topology map yet/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "dependency map" })).toHaveAttribute("href", "/dependencies");
  });
});
