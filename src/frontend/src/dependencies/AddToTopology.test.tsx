import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import type { Session, TopologyMapDocument } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { shopNodes, shopTopology } from "../topology/testTopology";
import { AddToTopology } from "./AddToTopology";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: { topologyMaps: vi.fn(), topologyMap: vi.fn(), createTopologyMap: vi.fn(), addToTopologyMap: vi.fn() },
  };
});

const person = (role: Session["role"]): Session => ({
  id: "1",
  email: "ana@example.com",
  displayName: "Ana",
  role,
  timeZone: null,
  look: { chosen: null, default: "console", mayChoose: true },
});

const target: TopologyMapDocument = {
  id: "m1",
  name: "Production platform",
  version: 2,
  zones: [{ id: "app", name: "App tier", kind: "plain", parent: null, x: 0, y: 0, width: 420, height: 300 }],
  blocks: [],
  lines: [],
};

const orders = shopNodes.orders.id;

beforeEach(() => {
  vi.mocked(api.topologyMaps).mockResolvedValue([
    { id: "m1", name: "Production platform", zones: 1, blocks: 0, linked: 0, version: 2, savedBy: "ana", savedAt: "" },
  ]);
  vi.mocked(api.topologyMap).mockResolvedValue({
    map: target,
    blocks: [],
    lines: [],
    suggestions: [],
    from: "",
    to: "",
    matches: [],
  });
  vi.mocked(api.addToTopologyMap).mockResolvedValue({ map: target, blocks: 3, lines: 2, already: 0 });
});

function renderAdd(role: Session["role"] = "Admin") {
  return render(
    <MemoryRouter initialEntries={["/dependencies?range=1h"]}>
      <SignedIn session={person(role)}>
        <AddToTopology pick={{ ids: [orders], name: "orders-api", map: shopTopology }} />
      </SignedIn>
    </MemoryRouter>,
  );
}

describe("AddToTopology", () => {
  it("AddToTopology_EditorWithoutTopologyEdit_OffersNothing", () => {
    const { container } = renderAdd("Editor");

    expect(container).toBeEmptyDOMElement();
  });

  it("AddToTopology_Add_SendsTheBlockItsCallsAndTheZoneFromTheVersionRead", async () => {
    const user = userEvent.setup();
    renderAdd();

    await user.click(screen.getByRole("button", { name: "+ Add to topology" }));
    await user.selectOptions(await screen.findByRole("combobox", { name: "Zone" }), "app");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(api.addToTopologyMap).toHaveBeenCalledTimes(1));
    const [id, addition] = vi.mocked(api.addToTopologyMap).mock.calls[0] ?? [
      "",
      { version: 0, zone: null, blocks: [], lines: [] },
    ];
    expect(addition.zone).toBe("app");
    expect(id).toBe("m1");
    expect(addition.version).toBe(2);
    expect(addition.blocks.map((one) => one.link)).toContain(orders);
    expect(addition.lines.every((one) => one.from === orders || one.to === orders)).toBe(true);
    expect(await screen.findByRole("link", { name: "Open Production platform →" })).toHaveAttribute(
      "href",
      "/topology/m1?range=1h",
    );
  });

  it("AddToTopology_MapChanged_ReadsItAgainAndSaysSo", async () => {
    const user = userEvent.setup();
    vi.mocked(api.addToTopologyMap).mockRejectedValueOnce(new ApiError(409, "changed"));
    renderAdd();

    await user.click(screen.getByRole("button", { name: "+ Add to topology" }));
    await screen.findByRole("combobox", { name: "Zone" });
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The map changed since it was read");
    await waitFor(() => expect(api.topologyMap).toHaveBeenCalledTimes(2));
  });

  it("AddToTopology_NewMap_MakesItThenAdds", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createTopologyMap).mockResolvedValue({ ...target, id: "m2", name: "Payments", zones: [] });
    renderAdd();

    await user.click(screen.getByRole("button", { name: "+ Add to topology" }));
    await user.selectOptions(await screen.findByRole("combobox", { name: "Map" }), "New map…");
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Payments");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(api.createTopologyMap).toHaveBeenCalledWith("Payments"));
    expect(vi.mocked(api.addToTopologyMap).mock.calls[0]?.[0]).toBe("m2");
  });
});
