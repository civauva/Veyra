import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import type { TopologyCatalog } from "../api/types";
import { applyCatalog } from "./topologyCatalog";
import { orderEventsId, shopCatalog, shopNodes, shopSeen, shopTopology } from "./testTopology";
import { TopologyMap } from "./TopologyMap";
import { SignedIn } from "../test/signedIn";
import { adminAccess, sessionWith } from "../users/testAccess";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { topology: vi.fn(), topologyCatalog: vi.fn(), saveTopologyCatalog: vi.fn() } };
});

/** The catalog as the server keeps it: a save replaces it, and the map is drawn with it, as the server does. */
let saved: TopologyCatalog;

beforeEach(() => {
  localStorage.clear();
  saved = shopCatalog;
  vi.mocked(api.topology).mockImplementation(() => Promise.resolve(applyCatalog(shopSeen, saved)));
  vi.mocked(api.topologyCatalog).mockImplementation(() => Promise.resolve(saved));
  vi.mocked(api.saveTopologyCatalog).mockImplementation((catalog) => {
    saved = catalog;

    return Promise.resolve(catalog);
  });
});

function renderMap() {
  return render(
    <MemoryRouter initialEntries={["/?range=1h"]}>
      <SignedIn session={sessionWith("Admin", adminAccess)}>
        <TopologyMap />
      </SignedIn>
    </MemoryRouter>,
  );
}

/** A block's card on the map, by its name. */
function card(name: string): HTMLElement {
  return screen.getByRole("button", { name: new RegExp(`^${name.replace(".", "\\.")},`) });
}

/** Opens the map and enters edit mode. */
async function startEditing() {
  const user = userEvent.setup();
  const view = renderMap();

  await user.click(await screen.findByRole("button", { name: "Edit topology" }));
  await screen.findByRole("toolbar", { name: "Edit the topology" });

  return { user, ...view };
}

/** The bar of edit mode. */
function bar(): HTMLElement {
  return screen.getByRole("toolbar", { name: "Edit the topology" });
}

describe("TopologyMap in edit mode", () => {
  it("TopologyMap_NotAnEditor_ShowsNoEdit", async () => {
    vi.mocked(api.topology).mockResolvedValue({ ...shopTopology, mayEdit: false });
    renderMap();

    await screen.findByRole("button", { name: /^orders-api,/ });

    expect(screen.queryByRole("button", { name: "Edit topology" })).not.toBeInTheDocument();
  });

  it("TopologyMap_ViewMode_ShowsWhatWasSetByHand", async () => {
    const { container } = renderMap();

    await screen.findByRole("button", { name: /^orders-api,/ });

    const declared = container.querySelector(`[data-edge="${shopNodes.orders.id}->${orderEventsId}#writes"]`);
    expect(declared).toHaveClass("topo-edge", "declared");
    expect(screen.getByText("writes · declared")).toBeInTheDocument();
    expect(card("order-events")).toHaveClass("declared");
    expect(within(card("order-events")).getByText("Declared")).toBeInTheDocument();
    expect(within(card("order-events")).getByText("no telemetry")).toBeInTheDocument();
    expect(within(card("orders-api")).getByText("Critical")).toBeInTheDocument();
    expect(within(card("billing-worker")).getByText("Low")).toBeInTheDocument();
    expect(within(card("catalog-api")).queryByText(/Critical|Normal|Low/)).not.toBeInTheDocument();
    expect(container.querySelector('[data-frame="group:sys-1"]')).toHaveTextContent("Shop 7 blocksCritical");
    expect(container.querySelector('[data-frame="group:sys-2"]')).toHaveTextContent("Billing 4 blocksNormal");
    expect(container.querySelector(`[data-edge="${shopNodes.agent.id}->${shopNodes.ordersDb.id}"]`)).toHaveClass(
      "reads",
    );
    expect(within(card("agent-sql-01")).getByText("reads 1 database")).toBeInTheDocument();
  });

  it("TopologyMap_PlacedAndHidden_ArePlacedInTheirGroupAndListed", async () => {
    saved = {
      ...shopCatalog,
      nodes: [
        ...shopCatalog.nodes,
        { id: shopNodes.sql01.id, system: null, criticality: null, pinned: null, hidden: true },
      ],
      blockPlaces: [{ grouping: "system", id: shopNodes.app01.id, group: "none", x: 300, y: 200 }],
    };
    const { container } = renderMap();

    await screen.findByRole("button", { name: /^orders-api,/ });

    // A block's place is kept from its group's corner (VEY-224).
    const none = container.querySelector('[data-frame="group:none"] > rect');
    const placed = card("app-01");
    expect(placed.querySelector(".topo-card")).toHaveAttribute("x", String(Number(none?.getAttribute("x")) + 300));
    expect(placed.querySelector(".topo-card")).toHaveAttribute("y", String(Number(none?.getAttribute("y")) + 200));
    expect(screen.queryByRole("button", { name: /^sql-01,/ })).not.toBeInTheDocument();
    const tray = screen.getByRole("region", { name: "Hidden blocks" });
    expect(tray).toHaveTextContent("Hidden · 1");
    expect(tray).toHaveTextContent("sql-01");
    // Show is for edit mode only.
    expect(within(tray).queryByRole("button", { name: "Show sql-01" })).not.toBeInTheDocument();
    expect(container.querySelector(".topo-svg.editing")).toBeNull();
  });

  it("TopologyMap_Connect_AddsADeclaredEdgeAndSavePutsTheCatalog", async () => {
    const { user, container } = await startEditing();

    expect(api.topologyCatalog).toHaveBeenCalledTimes(1);
    await user.click(within(bar()).getByRole("button", { name: "Connect" }));
    await user.click(card("payments-api"));
    await user.click(card("catalog-db"));

    const dialog = screen.getByRole("dialog", { name: "New dependency" });
    expect(within(dialog).getByText("payments-api")).toBeInTheDocument();
    expect(within(dialog).getByRole("combobox")).toHaveValue("catalog-db");
    await user.click(within(dialog).getByRole("button", { name: "reads" }));
    expect(within(dialog).getByText("payments-api reads data from catalog-db")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Critical" }));
    await user.type(within(dialog).getByPlaceholderText("Why it is there, such as a fallback"), "Prices for refunds");
    await user.click(within(dialog).getByRole("button", { name: "Add dependency" }));

    const id = `${shopNodes.payments.id}->${shopNodes.catalogDb.id}#reads`;
    expect(container.querySelector(`[data-edge="${id}"]`)).toHaveClass("declared");
    expect(screen.getByText("reads · declared")).toBeInTheDocument();
    expect(within(bar()).getByText("1 change")).toBeInTheDocument();
    expect(api.saveTopologyCatalog).not.toHaveBeenCalled();

    await user.click(within(bar()).getByRole("button", { name: "Save" }));

    expect(api.saveTopologyCatalog).toHaveBeenCalledWith({
      ...shopCatalog,
      edges: [
        ...shopCatalog.edges,
        {
          from: shopNodes.payments.id,
          to: shopNodes.catalogDb.id,
          kind: "reads",
          criticality: "critical",
          note: "Prices for refunds",
        },
      ],
    });
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "Edit the topology" })).not.toBeInTheDocument());
    // The map is read again, and the server's answer draws the new edge.
    await waitFor(() => expect(vi.mocked(api.topology).mock.calls.length).toBeGreaterThan(1));
    expect(container.querySelector(`[data-edge="${id}"]`)).toHaveClass("declared");
  });

  it("TopologyMap_ConnectToANewName_AddsADeclaredBlock", async () => {
    const { user } = await startEditing();

    await user.click(within(bar()).getByRole("button", { name: "Connect" }));
    await user.click(card("payments-api"));
    await user.click(screen.getByRole("button", { name: "name one outside the map" }));

    const dialog = screen.getByRole("dialog", { name: "New dependency" });
    await user.type(within(dialog).getByRole("combobox"), "adyen.com");
    expect(within(dialog).getByText("new external")).toBeInTheDocument();
    // The map draws what the dialog would add before it is added.
    expect(card("adyen.com")).toHaveClass("fresh");
    expect(screen.getByText("calls · new")).toBeInTheDocument();
    expect(within(bar()).getByText("No changes")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Add dependency" }));

    expect(card("adyen.com")).toHaveClass("declared");
    expect(card("adyen.com")).not.toHaveClass("fresh");
    await user.click(within(bar()).getByRole("button", { name: "Save" }));
    expect(vi.mocked(api.saveTopologyCatalog).mock.calls[0]?.[0].edges).toContainEqual({
      from: shopNodes.payments.id,
      to: "external::adyen.com",
      kind: "calls",
      criticality: null,
      note: null,
    });
    // The new outside block joins the system of the block that depends on it.
    expect(vi.mocked(api.saveTopologyCatalog).mock.calls[0]?.[0].nodes).toContainEqual({
      id: "external::adyen.com",
      system: "sys-2",
      criticality: null,
      pinned: null,
      hidden: false,
    });
  });

  it("TopologyMap_EscapeWhileConnecting_CancelsIt", async () => {
    const { user, container } = await startEditing();

    await user.click(within(bar()).getByRole("button", { name: "Connect" }));
    await user.click(card("payments-api"));
    expect(screen.getByRole("status")).toHaveTextContent("From payments-api");
    fireEvent.pointerMove(container.querySelector(".topo-svg") as Element, { clientX: 300, clientY: 300 });
    expect(container.querySelector(".topo-edge.pending")).not.toBeNull();

    await user.keyboard("{Escape}");

    expect(container.querySelector(".topo-edge.pending")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Pick the block that depends on another.");
    await user.click(card("catalog-db"));
    expect(screen.queryByRole("dialog", { name: "New dependency" })).not.toBeInTheDocument();
  });

  it("TopologyMap_Group_MakesASystemOfTheSelectedBlocks", async () => {
    const { user, container } = await startEditing();

    expect(within(bar()).getByRole("button", { name: "Group" })).toBeDisabled();
    await user.click(card("app-01"));
    await user.keyboard("{Shift>}");
    await user.click(card("sql-01"));
    await user.keyboard("{/Shift}");
    expect(screen.getByRole("heading", { name: "2 blocks selected" })).toBeInTheDocument();
    await user.click(within(bar()).getByRole("button", { name: "Group" }));

    const dialog = screen.getByRole("dialog", { name: "Group into a system" });
    await user.type(within(dialog).getByRole("combobox"), "Infrastructure");
    await user.click(within(dialog).getByRole("button", { name: "Low" }));
    await user.click(within(dialog).getByRole("button", { name: "Group" }));

    const frame = [...container.querySelectorAll("[data-frame^='group:']")].find((one) =>
      one.textContent?.startsWith("Infrastructure"),
    );
    expect(frame).toHaveTextContent("Infrastructure 2 blocksLow");
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("Infrastructure");

    await user.click(within(bar()).getByRole("button", { name: "Save" }));
    const put = vi.mocked(api.saveTopologyCatalog).mock.calls[0]?.[0];
    const made = put?.systems.find((one) => one.name === "Infrastructure");
    expect(made).toEqual({ id: expect.stringMatching(/^sys-/) as string, name: "Infrastructure", criticality: "low" });
    expect(frame?.getAttribute("data-frame")).toBe(`group:${made?.id ?? ""}`);
    expect(put?.nodes).toContainEqual({
      id: shopNodes.app01.id,
      system: made?.id,
      criticality: null,
      pinned: null,
      hidden: false,
    });
  });

  it("TopologyMap_System_RenamesAndRemoves", async () => {
    const { user, container } = await startEditing();

    await user.click(screen.getByRole("button", { name: /^Billing, system/ }));
    const name = screen.getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "Payments");
    await user.click(screen.getByRole("button", { name: "Rename" }));
    expect(container.querySelector('[data-frame="group:sys-2"]')).toHaveTextContent("Payments 4 blocks");

    await user.click(screen.getByRole("button", { name: "Move billing-worker out of Payments" }));
    expect(container.querySelector('[data-frame="group:sys-2"]')).toHaveTextContent("Payments 3 blocks");

    await user.click(screen.getByRole("button", { name: "Remove system" }));
    expect(container.querySelector('[data-frame="group:sys-2"]')).toBeNull();
    expect(card("payments-api")).toBeInTheDocument();
    expect(within(bar()).getByText("3 changes")).toBeInTheDocument();
  });

  it("TopologyMap_Criticality_SetsTheBadge", async () => {
    const { user } = await startEditing();

    await user.click(card("catalog-api"));
    await user.click(screen.getByRole("button", { name: "Critical" }));

    expect(within(card("catalog-api")).getByText("Critical")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Normal" }));

    expect(within(card("catalog-api")).queryByText(/Critical|Normal/)).not.toBeInTheDocument();
  });

  it("TopologyMap_HideAndShow_MoveABlockToTheTrayAndBack", async () => {
    const { user } = await startEditing();

    await user.click(card("catalog-api"));
    await user.click(within(bar()).getByRole("button", { name: "Hide" }));

    expect(screen.queryByRole("button", { name: /^catalog-api,/ })).not.toBeInTheDocument();
    const tray = screen.getByRole("region", { name: "Hidden blocks" });
    expect(tray).toHaveTextContent("Hidden · 1");

    await user.click(within(tray).getByRole("button", { name: "Show catalog-api" }));

    expect(card("catalog-api")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Hidden blocks" })).not.toBeInTheDocument();
    expect(within(bar()).getByText("2 changes")).toBeInTheDocument();
  });

  it("TopologyMap_UndoAndRedo_StepThroughTheChanges", async () => {
    const { user } = await startEditing();

    expect(within(bar()).getByRole("button", { name: "Undo" })).toBeDisabled();
    await user.click(card("catalog-api"));
    await user.click(within(bar()).getByRole("button", { name: "Hide" }));
    expect(screen.queryByRole("button", { name: /^catalog-api,/ })).not.toBeInTheDocument();

    await user.click(within(bar()).getByRole("button", { name: "Undo" }));
    expect(card("catalog-api")).toBeInTheDocument();
    expect(within(bar()).getByText("No changes")).toBeInTheDocument();

    await user.click(within(bar()).getByRole("button", { name: "Redo" }));
    expect(screen.queryByRole("button", { name: /^catalog-api,/ })).not.toBeInTheDocument();

    await user.keyboard("{Control>}z{/Control}");
    expect(card("catalog-api")).toBeInTheDocument();

    await user.keyboard("{Control>}y{/Control}");
    expect(screen.queryByRole("button", { name: /^catalog-api,/ })).not.toBeInTheDocument();
  });

  it("TopologyMap_DragABlock_PlacesItInItsGroupWhereItIsLetGo", async () => {
    const { user, container } = await startEditing();

    const shop = container.querySelector('[data-frame="group:sys-1"] > rect');
    const shopX = Number(shop?.getAttribute("x"));
    const shopY = Number(shop?.getAttribute("y"));
    const catalog = card("catalog-api");
    const before = catalog.querySelector(".topo-card");
    const x = Number(before?.getAttribute("x"));
    const y = Number(before?.getAttribute("y"));
    fireEvent.pointerDown(catalog, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 140, clientY: 160 });
    fireEvent.pointerMove(window, { clientX: 160, clientY: 190 });
    fireEvent.pointerUp(window, { clientX: 160, clientY: 190 });

    const after = card("catalog-api");
    expect(after.querySelector(".topo-card")).toHaveAttribute("x", String(x + 60));
    expect(after.querySelector(".topo-card")).toHaveAttribute("y", String(y + 90));
    expect(screen.getByText(/Placed by hand in Shop/)).toBeInTheDocument();

    // The place is saved from the group's corner, for the map and the city alike (VEY-224).
    await user.click(within(bar()).getByRole("button", { name: "Save" }));
    expect(vi.mocked(api.saveTopologyCatalog).mock.calls[0]?.[0].blockPlaces).toContainEqual({
      grouping: "system",
      id: shopNodes.catalog.id,
      group: "sys-1",
      x: x + 60 - shopX,
      y: y + 90 - shopY,
    });
  });

  it("TopologyMap_Host_TakesDeclaredBlocksAndCriticality", async () => {
    const { user } = await startEditing();

    await user.click(screen.getByRole("button", { name: "host" }));
    await user.click(screen.getByRole("button", { name: /^app-01, host/ }));

    const panel = screen.getByRole("region", { name: "Host app-01" });
    await user.click(within(panel).getByRole("button", { name: "Critical" }));
    await user.selectOptions(within(panel).getByRole("combobox", { name: "A block that runs here" }), "shop-web");
    await user.click(within(panel).getByRole("button", { name: "Add" }));
    expect(within(panel).getByRole("button", { name: "Take shop-web off app-01" })).toBeInTheDocument();

    await user.click(within(bar()).getByRole("button", { name: "Save" }));
    const put = vi.mocked(api.saveTopologyCatalog).mock.calls[0]?.[0];
    expect(put?.edges).toContainEqual({
      from: shopNodes.shopWeb.id,
      to: "host::app-01",
      kind: "runs-on",
      criticality: null,
      note: null,
    });
    expect(put?.nodes).toContainEqual({
      id: "host::app-01",
      system: null,
      criticality: "critical",
      pinned: null,
      hidden: false,
    });
  });

  it("TopologyMap_DragAFrameHeading_MovesTheWholeGroup", async () => {
    const { user } = await startEditing();
    const at = (name: string) => {
      const box = card(name).querySelector(".topo-card");

      return { x: Number(box?.getAttribute("x")), y: Number(box?.getAttribute("y")) };
    };

    await user.click(screen.getByRole("button", { name: "host" }));
    const storefront = at("storefront-api");
    const orders = at("orders-api");
    const heading = screen.getByRole("button", { name: /^app-01, host/ });
    fireEvent.pointerDown(heading, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 140, clientY: 160 });
    fireEvent.pointerUp(window, { clientX: 140, clientY: 160 });

    expect(at("storefront-api")).toEqual({ x: storefront.x + 40, y: storefront.y + 60 });
    expect(at("orders-api")).toEqual({ x: orders.x + 40, y: orders.y + 60 });
    expect(screen.getByRole("region", { name: "Host app-01" })).toBeInTheDocument();
  });

  it("TopologyMap_DragOneOfSeveralSelected_MovesThemAllTogether", async () => {
    const { user } = await startEditing();
    const at = (name: string) => {
      const box = card(name).querySelector(".topo-card");

      return { x: Number(box?.getAttribute("x")), y: Number(box?.getAttribute("y")) };
    };
    const catalogAt = at("catalog-api");
    const sqlAt = at("sql-01");

    await user.click(card("catalog-api"));
    await user.keyboard("{Shift>}");
    await user.click(card("sql-01"));
    await user.keyboard("{/Shift}");
    fireEvent.pointerDown(card("sql-01"), { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 140, clientY: 160 });
    fireEvent.pointerUp(window, { clientX: 140, clientY: 160 });

    expect(at("catalog-api")).toEqual({ x: catalogAt.x + 40, y: catalogAt.y + 60 });
    expect(at("sql-01")).toEqual({ x: sqlAt.x + 40, y: sqlAt.y + 60 });
    expect(screen.getByRole("heading", { name: "2 blocks selected" })).toBeInTheDocument();

    // The arrow keys move them together too, and one Undo takes back the whole move.
    card("sql-01").focus();
    await user.keyboard("{Shift>}{ArrowLeft}{/Shift}");
    expect(at("catalog-api")).toEqual({ x: catalogAt.x + 39, y: catalogAt.y + 60 });
    expect(at("sql-01")).toEqual({ x: sqlAt.x + 39, y: sqlAt.y + 60 });
    await user.click(within(bar()).getByRole("button", { name: "Undo" }));
    await user.click(within(bar()).getByRole("button", { name: "Undo" }));
    expect(at("catalog-api")).toEqual(catalogAt);
    expect(at("sql-01")).toEqual(sqlAt);
  });

  it("TopologyMap_DragTheCorner_ResizesTheSelectedBlockWithinItsLimits", async () => {
    const { user, container } = await startEditing();
    const sizeOf = () => {
      const box = card("catalog-api").querySelector(".topo-card");

      return { width: Number(box?.getAttribute("width")), height: Number(box?.getAttribute("height")) };
    };

    await user.click(card("catalog-api"));
    const corner = container.querySelector(`[data-resize="${shopNodes.catalog.id}"]`) as Element;
    fireEvent.pointerDown(corner, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 160, clientY: 130 });
    fireEvent.pointerUp(window, { clientX: 160, clientY: 130 });

    // The card grows by the drag, stays selected, and says its size beside Default size (VEY-169).
    expect(sizeOf()).toEqual({ width: 188, height: 92 });
    expect(screen.getByRole("heading", { name: "catalog-api" })).toBeInTheDocument();
    expect(screen.getByText("188 × 92")).toBeInTheDocument();

    // Alt and the arrow keys resize it from the keyboard; it never grows past its largest.
    card("catalog-api").focus();
    await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
    expect(sizeOf()).toEqual({ width: 198, height: 92 });
    fireEvent.pointerDown(container.querySelector(`[data-resize="${shopNodes.catalog.id}"]`) as Element, {
      button: 0,
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(window, { clientX: 2000, clientY: 2000 });
    fireEvent.pointerUp(window, { clientX: 2000, clientY: 2000 });
    expect(sizeOf()).toEqual({ width: 480, height: 240 });

    await user.click(within(bar()).getByRole("button", { name: "Save" }));
    expect(vi.mocked(api.saveTopologyCatalog).mock.calls[0]?.[0].nodes).toContainEqual(
      expect.objectContaining({ id: shopNodes.catalog.id, size: { width: 480, height: 240 } }),
    );

    await user.click(await screen.findByRole("button", { name: "Edit topology" }));
    await user.click(card("catalog-api"));
    await user.click(screen.getByRole("button", { name: "Default size" }));
    expect(sizeOf()).toEqual({ width: 128, height: 62 });
  });

  it("TopologyMap_Arrange_LaysTheMapOutAgainAsOneChange_AndAutomaticPutsEveryBlockBack", async () => {
    const { user } = await startEditing();
    const top = (name: string) => Number(card(name).querySelector(".topo-card")?.getAttribute("y"));

    await user.click(within(bar()).getByRole("button", { name: "Arrange" }));
    const menu = screen.getByRole("menu", { name: "Arrange the map" });
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.querySelector("strong")?.textContent),
    ).toEqual(["Automatic", "Waterfall", "Star", "Grid"]);
    await user.click(within(menu).getByRole("menuitem", { name: /^Waterfall/ }));

    // Callers above what they call, every block placed, the menu closed, and one change to undo (VEY-169).
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(top("shop-web")).toBeLessThan(top("storefront-api"));
    expect(top("storefront-api")).toBeLessThan(top("catalog-api"));
    expect(within(bar()).getByText("1 change")).toBeInTheDocument();
    await user.click(card("catalog-api"));
    expect(screen.getByText(/Placed by hand in Shop/)).toBeInTheDocument();

    await user.click(within(bar()).getByRole("button", { name: "Arrange" }));
    await user.click(screen.getByRole("menuitem", { name: /^Automatic/ }));
    await user.click(card("catalog-api"));
    expect(screen.getByText(/In its column in Shop/)).toBeInTheDocument();

    // Escape closes the menu and gives the focus back to its button.
    await user.click(within(bar()).getByRole("button", { name: "Arrange" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(within(bar()).getByRole("button", { name: "Arrange" })).toHaveFocus();
  });

  it("TopologyMap_PutBack_ReturnsAMovedBlockToItsColumn", async () => {
    const { user } = await startEditing();
    const left = () => Number(card("catalog-api").querySelector(".topo-card")?.getAttribute("x"));

    await user.click(card("catalog-api"));
    const before = left();
    expect(within(bar()).getByRole("button", { name: "Put back" })).toBeDisabled();
    card("catalog-api").focus();
    await user.keyboard("{ArrowRight}");
    expect(left()).toBe(before + 10);
    expect(screen.getByText(/Placed by hand in Shop/)).toBeInTheDocument();

    await user.click(within(bar()).getByRole("button", { name: "Put back" }));

    expect(left()).toBe(before);
    expect(screen.getByText(/In its column in Shop/)).toBeInTheDocument();
  });

  it("TopologyMap_AltArrowOnAFrameHeading_GrowsTheGroupsSavedWidth", async () => {
    const { user, container } = await startEditing();
    const box = () => container.querySelector('[data-frame="group:sys-2"] > rect');
    const width = Number(box()?.getAttribute("width"));

    screen.getByRole("button", { name: /^Billing, system/ }).focus();
    await user.keyboard("{Alt>}{ArrowRight}{/Alt}");

    // Alt and an arrow on a focused group's name resize the group (VEY-224).
    expect(box()).toHaveAttribute("width", String(width + 10));
    await user.click(within(bar()).getByRole("button", { name: "Save" }));
    expect(vi.mocked(api.saveTopologyCatalog).mock.calls[0]?.[0].groupPlaces).toContainEqual(
      expect.objectContaining({ grouping: "system", id: "sys-2", width: width + 10 }),
    );
  });

  it("TopologyMap_RenameAnEnvironment_WritesItsLabel", async () => {
    const { user, container } = await startEditing();

    await user.click(screen.getByRole("button", { name: "environment" }));
    await user.click(screen.getByRole("button", { name: /^production, environment/ }));
    await user.type(screen.getByRole("textbox", { name: "Name in the map and the city" }), "Live");
    await user.click(screen.getByRole("button", { name: "Rename" }));

    // The label is the environment's name in both pictures; telemetry keeps its own (VEY-224).
    expect(container.querySelector('[data-frame="group:environment:production"]')).toHaveTextContent(/^Live/);
    await user.click(within(bar()).getByRole("button", { name: "Save" }));
    expect(vi.mocked(api.saveTopologyCatalog).mock.calls[0]?.[0].groupPlaces).toContainEqual(
      expect.objectContaining({ grouping: "environment", id: "environment:production", label: "Live" }),
    );
  });

  it("TopologyMap_DeclaredEdge_DeletesWithTheDeleteKey", async () => {
    const { user, container } = await startEditing();

    const edge = screen.getByRole("button", { name: /^orders-api writes order-events/ });
    await user.click(edge);
    expect(screen.getByRole("heading", { name: "Declared edge" })).toBeInTheDocument();

    await user.keyboard("{Delete}");

    expect(container.querySelector(`[data-edge="${shopNodes.orders.id}->${orderEventsId}#writes"]`)).toBeNull();
    expect(screen.queryByRole("button", { name: /^order-events,/ })).not.toBeInTheDocument();
    expect(within(bar()).getByText("1 change")).toBeInTheDocument();
  });

  it("TopologyMap_Cancel_AsksAndDiscardsTheChanges", async () => {
    const { user } = await startEditing();

    await user.click(card("catalog-api"));
    await user.click(within(bar()).getByRole("button", { name: "Hide" }));
    await user.click(within(bar()).getByRole("button", { name: "Cancel" }));

    expect(within(bar()).getByText("Discard 1 change?")).toBeInTheDocument();
    await user.click(within(bar()).getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByRole("button", { name: /^catalog-api,/ })).not.toBeInTheDocument();

    await user.click(within(bar()).getByRole("button", { name: "Cancel" }));
    await user.click(within(bar()).getByRole("button", { name: "Discard" }));

    expect(screen.queryByRole("toolbar", { name: "Edit the topology" })).not.toBeInTheDocument();
    expect(card("catalog-api")).toBeInTheDocument();
    expect(api.saveTopologyCatalog).not.toHaveBeenCalled();
  });

  it("TopologyMap_SaveRefused_ShowsTheProblemBesideSave", async () => {
    vi.mocked(api.saveTopologyCatalog).mockRejectedValue(new ApiError(400, "Two systems share the name Shop."));
    const { user } = await startEditing();

    await user.click(card("catalog-api"));
    await user.click(within(bar()).getByRole("button", { name: "Hide" }));
    await user.click(within(bar()).getByRole("button", { name: "Save" }));

    expect(await within(bar()).findByRole("alert")).toHaveTextContent("Two systems share the name Shop.");
    expect(bar()).toBeInTheDocument();
    expect(within(bar()).getByText("1 change")).toBeInTheDocument();
  });
});
