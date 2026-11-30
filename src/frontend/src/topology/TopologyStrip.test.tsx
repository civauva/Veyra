import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { shopTopology } from "./testTopology";
import { TopologyStrip } from "./TopologyStrip";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { topology: vi.fn() } };
});

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.topology).mockResolvedValue(shopTopology);
});

describe("TopologyStrip", () => {
  it("TopologyStrip_Summary_ShowsBlocksDegradedPathsAndHealthyBlocks", async () => {
    render(
      <MemoryRouter>
        <TopologyStrip onOpen={() => undefined} />
      </MemoryRouter>,
    );

    const strip = await screen.findByRole("region", { name: "Topology" });
    expect(strip).toHaveTextContent("13 blocks");
    expect(strip).toHaveTextContent("3 degraded paths");
    expect(strip).toHaveTextContent("orders-api → orders-db · 6.2% errors");
    expect(strip).toHaveTextContent("9 blocks healthy");
    expect(screen.getByRole("button", { name: "What Topology means" })).toBeInTheDocument();
  });

  it("TopologyStrip_NothingDegraded_SaysSo", async () => {
    vi.mocked(api.topology).mockResolvedValue({
      ...shopTopology,
      summary: { nodes: 2, healthy: 2, degradedEdges: 0, worstEdge: null },
    });
    render(
      <MemoryRouter>
        <TopologyStrip onOpen={() => undefined} />
      </MemoryRouter>,
    );

    expect(await screen.findByText("No degraded paths")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Topology" })).toHaveTextContent("2 blocks healthy");
  });

  it("TopologyStrip_Open_SwitchesToAdvancedAndOpensTheMap", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(
      <MemoryRouter>
        <TopologyStrip onOpen={onOpen} />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole("button", { name: "Open the map in Advanced →" }));

    expect(localStorage.getItem("veyra.view")).toBe("advanced");
    expect(onOpen).toHaveBeenCalledOnce();
  });
});
