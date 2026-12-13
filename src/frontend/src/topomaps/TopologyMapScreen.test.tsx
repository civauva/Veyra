import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import type { TopologyMapDocument, TopologyMapView } from "../api/types";
import { SessionContext } from "../session/SessionContext";
import { productionMap, productionView, summaryOf } from "./testTopologyMaps";
import { TopologyMapScreen } from "./TopologyMapScreen";
import { TopologyMapsScreen } from "./TopologyMapsScreen";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      topologyMaps: vi.fn(),
      topologyMap: vi.fn(),
      createTopologyMap: vi.fn(),
      saveTopologyMap: vi.fn(),
      deleteTopologyMap: vi.fn(),
    },
  };
});

/** Shows where the router is, so a test sees a redirect or a link followed. */
function Where() {
  const location = useLocation();

  const navigate = useNavigate();

  return (
    <>
      <output data-testid="where">{`${location.pathname}${location.search}`}</output>
      {/* The browser's Back, as a test presses it. */}
      <button type="button" onClick={() => navigate(-1)}>
        Browser back
      </button>
    </>
  );
}

/** Renders the topology pages at an address, signed in with a role. */
function renderAt(path: string, role: "Admin" | "Viewer" = "Admin") {
  const session = {
    id: "1",
    email: "ana@example.com",
    displayName: "Ana Admin",
    role,
    timeZone: null,
    look: { chosen: null, default: "console", mayChoose: true },
  };

  return render(
    <SessionContext.Provider value={{ state: { status: "signedIn", session } } as never}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/topology" element={<TopologyMapsScreen />} />
          <Route
            path="/topology/:map"
            element={
              <>
                <TopologyMapScreen />
                <Where />
              </>
            }
          />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </SessionContext.Provider>,
  );
}

/** A block's card on the map, by its name. */
function card(name: string): HTMLElement {
  return screen.getByRole("button", { name: new RegExp(`^${name},`) });
}

/** The view with some blocks in other states, as a test needs them. */
function withStates(change: Partial<Record<string, TopologyMapView["blocks"][number]["state"]>>): TopologyMapView {
  return {
    ...productionView,
    blocks: productionView.blocks.map((one) => ({ ...one, state: change[one.id] ?? one.state })),
  };
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.topologyMaps).mockResolvedValue([
    summaryOf(productionMap),
    { ...summaryOf(productionMap), id: "payments", name: "Payments" },
  ]);
  vi.mocked(api.topologyMap).mockResolvedValue(productionView);
  vi.mocked(api.saveTopologyMap).mockReset();
  vi.mocked(api.saveTopologyMap).mockImplementation((map: TopologyMapDocument) =>
    Promise.resolve({ ...map, version: map.version + 1 }),
  );
});

describe("TopologyMapsScreen", () => {
  it("TopologyMapsScreen_Maps_OpensTheFirstKeepingTheRange", async () => {
    renderAt("/topology?range=1h");

    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/topology/production?range=1h"));
  });

  it("TopologyMapsScreen_None_ExplainsAndMakesOne", async () => {
    const user = userEvent.setup();
    vi.mocked(api.topologyMaps).mockResolvedValue([]);
    vi.mocked(api.createTopologyMap).mockResolvedValue({ ...productionMap, id: "payments", name: "Payments" });
    renderAt("/topology?range=1h");

    expect(await screen.findByRole("heading", { name: /No topology map yet/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add from the dependency map" })).toHaveAttribute(
      "href",
      "/dependencies?range=1h",
    );

    await user.type(screen.getByLabelText("Name"), "Payments");
    await user.click(screen.getByRole("button", { name: "Make the map" }));

    expect(api.createTopologyMap).toHaveBeenCalledWith("Payments");
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/topology/payments?edit=1&range=1h"));
  });

  it("TopologyMapsScreen_NoneAndRefused_SaysWhichRightItNeeds", async () => {
    const user = userEvent.setup();
    vi.mocked(api.topologyMaps).mockResolvedValue([]);
    vi.mocked(api.createTopologyMap).mockRejectedValue(new ApiError(403, "Forbidden"));
    renderAt("/topology");

    await user.type(await screen.findByLabelText("Name"), "Payments");
    await user.click(screen.getByRole("button", { name: "Make the map" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("needs Edit on the Topology maps area");
  });

  it("TopologyMapsScreen_ViewerWithNone_OffersNoForm", async () => {
    vi.mocked(api.topologyMaps).mockResolvedValue([]);
    renderAt("/topology", "Viewer");

    expect(await screen.findByText(/Making a map needs Edit on the Topology maps area/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Make the map" })).toBeNull();
  });
});

describe("TopologyMapScreen", () => {
  it("TopologyMapScreen_View_DrawsEveryState", async () => {
    vi.mocked(api.topologyMap).mockResolvedValue(withStates({ lb: "unseen", payments: "hidden" }));
    const { container } = renderAt("/topology/production?range=1h");

    expect(await screen.findByRole("heading", { name: "Production platform" })).toBeInTheDocument();
    expect(screen.getByText("1 critical")).toBeInTheDocument();
    expect(screen.getByText("1 warning")).toBeInTheDocument();
    expect(screen.getByText(/10 blocks · 7 linked · last changed 2 Dec by Dražan/)).toBeInTheDocument();

    expect(card("orders-api")).toHaveClass("tm-card", "critical");
    expect(within(card("orders-api")).getByText("96/s · 6.2% err · 1.2s")).toHaveClass("advanced-only");
    expect(card("orders-db")).toHaveClass("warning");
    expect(card("Edge firewall")).toHaveClass("drawn");
    expect(within(card("Edge firewall")).getByText("Network · drawn only")).toBeInTheDocument();
    expect(card("reports-db")).toHaveClass("quiet");
    expect(within(card("reports-db")).getByText("Quiet 7 days")).toBeInTheDocument();
    expect(within(card("lb-01")).getByText("No telemetry in this range")).toBeInTheDocument();
    expect(card("A block you cannot see")).toHaveClass("hidden");
    expect(screen.queryByText("31/s · 0.1% err · 340ms")).toBeNull();

    expect(container.querySelector('[data-line="l5"]')).toHaveClass("tm-line", "failing");
    expect(container.querySelector('[data-line="l1"]')).toHaveClass("drawn");
    expect(container.querySelector('[data-line="l6"]')).toHaveClass("none");
    expect(screen.getByRole("button", { name: "orders-api reads orders-db, 6.2% err" })).toBeInTheDocument();
    expect(screen.getByText("2 dependencies")).toBeInTheDocument();
    expect(api.topologyMap).toHaveBeenCalledWith("production", expect.any(URLSearchParams), expect.anything());
  });

  it("TopologyMapScreen_SelectBlock_ShowsItsPanelWithOpenCarryingTheTime", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?range=1h");

    await user.click(await screen.findByRole("button", { name: /^orders-api,/ }));

    const side = screen.getByRole("complementary", { name: "Selected" });
    expect(within(side).getByRole("heading", { name: "orders-api" })).toBeInTheDocument();
    expect(within(side).getByText(/Linked to the service orders-api/)).toBeInTheDocument();
    expect(within(side).getByRole("link", { name: "Open orders-api" })).toHaveAttribute(
      "href",
      "/services/orders-api?environment=production&range=1h",
    );
    expect(within(side).getByText("6.2%")).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("block=orders");
  });

  it("TopologyMapScreen_SelectLine_OpensItsCallsOnTheDependencyMap", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?range=1h");

    await user.click(await screen.findByRole("button", { name: "orders-api reads orders-db, 6.2% err" }));

    expect(screen.getByRole("link", { name: "Open its calls →" })).toHaveAttribute(
      "href",
      `/dependencies?flow=${encodeURIComponent("service:production:orders-api->database:production:orders-db")}&range=1h`,
    );
  });

  it("TopologyMapScreen_NothingSelected_SaysWhatNeedsYou", async () => {
    renderAt("/topology/production?range=1h");

    const side = await screen.findByRole("complementary", { name: "Map summary" });
    expect(within(side).getByRole("link", { name: "orders-api" })).toHaveAttribute(
      "href",
      "/services/orders-api?environment=production&range=1h",
    );
    expect(within(side).getByText("3 drawn only: telemetry does not see them.")).toBeInTheDocument();
    expect(within(side).getByText(/Quiet for 7 days: reports-db/)).toBeInTheDocument();
  });

  it("TopologyMapScreen_AddSuggestion_SavesTheLineWithTheVersionRead", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production");

    await user.click(await screen.findByRole("button", { name: "Review →" }));
    await user.click(
      within(screen.getByRole("complementary")).getByRole("button", { name: "Add shop-web to catalog-api" }),
    );

    const sent = vi.mocked(api.saveTopologyMap).mock.calls[0]?.[0];
    expect(sent?.version).toBe(3);
    expect(sent?.blocks.at(-1)).toMatchObject({ name: "catalog-api", link: "service:production:catalog-api" });
    expect(sent?.lines.at(-1)).toMatchObject({ from: "web", to: sent?.blocks.at(-1)?.id });
    expect(await screen.findByText("shop-web → catalog-api is on the map.")).toBeInTheDocument();
  });

  it("TopologyMapScreen_DismissSuggestion_KeepsItsEdge", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?review=1");

    await user.click(await screen.findByRole("button", { name: "Dismiss payments-api to orders-db" }));

    const sent = vi.mocked(api.saveTopologyMap).mock.calls[0]?.[0];
    expect(sent?.dismissed).toEqual(["service:production:payments-api->database:production:orders-db"]);
    expect(sent?.lines).toHaveLength(productionMap.lines.length);
  });

  it("TopologyMapScreen_SuggestionRefusedAsChanged_OffersReload", async () => {
    const user = userEvent.setup();
    vi.mocked(api.saveTopologyMap).mockRejectedValue(new ApiError(409, "Changed"));
    renderAt("/topology/production?review=1");

    await user.click(await screen.findByRole("button", { name: "Add payments-api to orders-db" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The map changed since you opened it.");
    const calls = vi.mocked(api.topologyMap).mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(vi.mocked(api.topologyMap).mock.calls.length).toBeGreaterThan(calls));
  });

  it("TopologyMapScreen_Viewer_OffersNoEdit", async () => {
    renderAt("/topology/production?review=1", "Viewer");

    expect(await screen.findByText("Adding them needs Edit on the Topology maps area.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Add payments-api/ })).toBeNull();
  });

  it("TopologyMapScreen_EditMoveByKeyboardUndoAndSave_SavesTheDraft", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production");

    await user.click(await screen.findByRole("button", { name: "Edit" }));
    expect(screen.getByRole("toolbar", { name: "Edit the map" })).toBeInTheDocument();

    await user.click(card("shop-web"));
    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowDown}");
    expect(card("shop-web")).toHaveStyle({ left: "568px", top: "72px" });

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(card("shop-web")).toHaveStyle({ left: "568px", top: "64px" });

    await user.click(screen.getByRole("button", { name: "Save" }));

    const sent = vi.mocked(api.saveTopologyMap).mock.calls[0]?.[0];
    expect(sent?.version).toBe(3);
    expect(sent?.blocks.find((one) => one.id === "web")).toMatchObject({ x: 568, y: 64 });
    await waitFor(() => expect(screen.getByTestId("where")).not.toHaveTextContent("edit=1"));
  });

  it("TopologyMapScreen_EditAddBlockAndDrawLine_SavesThem", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: "Block" }));
    await user.click(screen.getByRole("menuitem", { name: "Vendor" }));
    const name = screen.getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "Twilio");

    await user.click(screen.getByRole("button", { name: "Line" }));
    await user.click(card("payments-api"));
    await user.click(card("Twilio"));
    await user.click(screen.getByRole("button", { name: "Save" }));

    const sent = vi.mocked(api.saveTopologyMap).mock.calls[0]?.[0];
    const twilio = sent?.blocks.find((one) => one.name === "Twilio");
    expect(twilio).toMatchObject({ kind: "vendor", link: null });
    expect(sent?.lines.at(-1)).toMatchObject({ from: "payments", to: twilio?.id, kind: "calls" });
  });

  it("TopologyMapScreen_EditDeleteByKey_TakesTheBlockAndItsLines", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: /^Stripe,/ }));
    await user.keyboard("{Delete}");

    expect(screen.queryByRole("button", { name: /^Stripe,/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save" }));
    const sent = vi.mocked(api.saveTopologyMap).mock.calls[0]?.[0];
    expect(sent?.lines.some((one) => one.to === "stripe")).toBe(false);
  });

  it("TopologyMapScreen_EditShiftClickTwo_MovesAndDeletesBoth", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: /^shop-web,/ }));
    await user.keyboard("{Shift>}");
    await user.click(card("orders-api"));
    await user.keyboard("{/Shift}");

    expect(screen.getByRole("heading", { name: "2 selected" })).toBeInTheDocument();
    expect(card("shop-web")).toHaveAttribute("aria-pressed", "true");
    expect(card("orders-api")).toHaveAttribute("aria-pressed", "true");

    await user.keyboard("{ArrowRight}");
    expect(card("shop-web")).toHaveStyle({ left: "560px" });
    expect(card("orders-api")).toHaveStyle({ left: "560px" });

    await user.keyboard("{Delete}");
    expect(screen.queryByRole("button", { name: /^shop-web,/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^orders-api,/ })).toBeNull();
  });

  it("TopologyMapScreen_EditCtrlA_SelectsEveryBlockAndZone", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: /^shop-web,/ }));
    await user.keyboard("{Control>}a{/Control}");

    const all = productionMap.blocks.length + productionMap.zones.length;
    expect(screen.getByRole("heading", { name: `${all} selected` })).toBeInTheDocument();
  });

  it("TopologyMapScreen_EditDragACornerHandle_ResizesTheBlock", async () => {
    const user = userEvent.setup();
    const { container } = renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: /^shop-web,/ }));
    const corner = container.querySelector('[data-handle="se"]') as HTMLElement;
    expect(corner).not.toBeNull();

    fireEvent.pointerDown(corner, { pointerId: 1, button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(corner, { pointerId: 1, clientX: 170, clientY: 140 });
    fireEvent.pointerUp(corner, { pointerId: 1, clientX: 170, clientY: 140 });

    expect(card("shop-web")).toHaveStyle({ width: "240px", height: "130px" });
    await user.click(screen.getByRole("button", { name: "Save" }));
    const sent = vi.mocked(api.saveTopologyMap).mock.calls[0]?.[0];
    expect(sent?.blocks.find((one) => one.id === "web")).toMatchObject({ width: 240, height: 130 });
  });

  it("TopologyMapScreen_EditLineUpTwo_PutsThemOnOneLeftEdgeAsOneUndo", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: /^customers,/i }));
    await user.keyboard("{Shift>}");
    await user.click(card("shop-web"));
    await user.keyboard("{/Shift}");
    await user.click(screen.getByRole("button", { name: "Line up" }));
    await user.click(screen.getByRole("menuitem", { name: "Line up the left edges" }));

    expect(card("shop-web")).toHaveStyle({ left: "24px" });
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(card("shop-web")).toHaveStyle({ left: "552px" });
  });

  it("TopologyMapScreen_EditCopyAndPaste_AddsADrawnOnlyCopySelected", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: /^Stripe,/ }));
    await user.keyboard("{Control>}c{/Control}{Control>}v{/Control}");

    const stripes = screen.getAllByRole("button", { name: /^Stripe,/ });
    expect(stripes).toHaveLength(2);
    expect(stripes[1]).toHaveAttribute("aria-pressed", "true");
    expect(stripes[1]?.getAttribute("aria-label")).toContain("Stripe,");
  });

  it("TopologyMapScreen_EditRightClickKeepInPlace_PinsTheBlock", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1");

    fireEvent.contextMenu(await screen.findByRole("button", { name: /^orders-api,/ }), { clientX: 200, clientY: 200 });
    const menu = screen.getByRole("menu", { name: "The block" });
    await user.click(within(menu).getByRole("menuitem", { name: "Keep in place when arranging" }));

    expect(screen.queryByRole("menu")).toBeNull();
    expect(card("orders-api")).toHaveClass("pinned");
    await user.click(screen.getByRole("button", { name: "Save" }));
    const sent = vi.mocked(api.saveTopologyMap).mock.calls[0]?.[0];
    expect(sent?.blocks.find((one) => one.id === "orders")?.pinned).toBe(true);
  });

  it("TopologyMapScreen_FindByName_SelectsTheBlock", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production");

    await user.click(await screen.findByRole("button", { name: "Find" }));
    await user.type(screen.getByRole("textbox", { name: "Find a block by name" }), "pay{Enter}");

    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("block=payments"));
  });

  it("TopologyMapScreen_QuestionMark_ListsTheShortcuts", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: /^shop-web,/ }));
    await user.keyboard("?");

    const sheet = screen.getByRole("dialog", { name: "Shortcuts" });
    expect(within(sheet).getByText("Ctrl + D")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Shortcuts" })).toBeNull();
  });

  it("TopologyMapScreen_EditSeenLineOnTheCanvas_IsKeptWithAClick", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: /^Keep payments-api calls orders-db/ }));

    expect(screen.queryByRole("button", { name: /^Keep payments-api/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save" }));
    const sent = vi.mocked(api.saveTopologyMap).mock.calls[0]?.[0];
    expect(sent?.lines.at(-1)).toMatchObject({ from: "payments", to: "ordersdb" });
  });

  it("TopologyMapScreen_DetectAddAllInEditMode_DrawsEveryOneAsOneUndo", async () => {
    const user = userEvent.setup();
    const twoMissing: TopologyMapView = {
      ...productionView,
      suggestions: [
        ...productionView.suggestions,
        {
          edge: "service:production:checkout->service:production:orders-api",
          from: "service:production:checkout",
          to: "service:production:orders-api",
          fromName: "checkout",
          toName: "orders-api",
          fromBlock: null,
          toBlock: "orders",
          kind: "calls",
          callsPerSecond: 8,
        },
      ],
    };
    vi.mocked(api.topologyMap).mockResolvedValue(twoMissing);
    renderAt("/topology/production?edit=1&review=1");

    await user.click(await screen.findByRole("button", { name: "Add all 2" }));

    expect(card("catalog-api")).toBeInTheDocument();
    expect(card("checkout")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.queryByRole("button", { name: /^checkout,/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^catalog-api,/ })).toBeNull();
  });

  it("TopologyMapScreen_DetectLink_SavesTheBlockLinked", async () => {
    const user = userEvent.setup();
    vi.mocked(api.topologyMap).mockResolvedValue({
      ...productionView,
      matches: [{ block: "stripe", link: "vendor:api.stripe.com", name: "api.stripe.com" }],
    });
    renderAt("/topology/production?review=1");

    await user.click(await screen.findByRole("button", { name: "Link Stripe to api.stripe.com" }));

    const sent = vi.mocked(api.saveTopologyMap).mock.calls[0]?.[0];
    expect(sent?.blocks.find((one) => one.id === "stripe")?.link).toBe("vendor:api.stripe.com");
  });

  it("TopologyMapScreen_DetectCheckShowThem_SelectsTheSilentLine", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?review=1");

    const check = await screen.findByText(/saw no calls in this range, such as orders-api → reports-db/);
    await user.click(within(check.closest("li") as HTMLElement).getByRole("button", { name: "Show them" }));

    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("line=l6"));
  });

  it("TopologyMapScreen_EditBringInNeighbours_DrawsWhatTheBlockCalls", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1");

    fireEvent.contextMenu(await screen.findByRole("button", { name: /^shop-web,/ }), { clientX: 100, clientY: 100 });
    await user.click(screen.getByRole("menuitem", { name: "Bring in its neighbours" }));

    expect(card("catalog-api")).toBeInTheDocument();
    expect(screen.getByText("1 neighbour is drawn beside shop-web. Save keeps it.")).toBeInTheDocument();
  });

  it("TopologyMapScreen_EditArrangeFlow_PreviewsThenAppliesAsOneUndo", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1");

    const before = (await screen.findByRole("button", { name: /^Stripe,/ })).style.top;
    await user.click(screen.getByRole("button", { name: "Arrange" }));
    await user.click(screen.getByRole("menuitem", { name: /^Flow, by calls/ }));

    const preview = screen.getByRole("region", { name: "Preview" });
    expect(preview).toHaveTextContent("Arrange the whole map: Flow, by calls");
    const after = card("Stripe").style.top;
    await user.click(within(preview).getByRole("button", { name: "Before" }));
    expect(card("Stripe").style.top).toBe(before);
    await user.click(within(preview).getByRole("button", { name: "After" }));
    expect(card("Stripe").style.top).toBe(after);

    await user.click(within(preview).getByRole("button", { name: "Apply" }));
    expect(screen.queryByRole("region", { name: "Preview" })).toBeNull();
    expect(card("Stripe").style.top).toBe(after);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(card("Stripe").style.top).toBe(before);
  });

  it("TopologyMapScreen_EditGroupByTierCancelled_ChangesNothing", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: "Group" }));
    await user.click(screen.getByRole("menuitem", { name: /^By tier/ }));
    expect(screen.getByRole("region", { name: "Preview" })).toHaveTextContent("Group the whole map by tier");
    expect(screen.getByRole("button", { name: /^Stripe, .*in Users and outside/ })).toBeInTheDocument();

    await user.click(within(screen.getByRole("region", { name: "Preview" })).getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: /^Stripe, .*in Internet/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
  });

  it("TopologyMapScreen_EditWhilePreviewing_ChangesNothingUnderIt", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: /^Stripe,/ }));
    await user.click(screen.getByRole("button", { name: "Arrange" }));
    await user.click(screen.getByRole("menuitem", { name: /^Grid/ }));
    await user.keyboard("{Delete}");

    expect(screen.getByRole("button", { name: /^Stripe,/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Duplicate" })).toBeNull();
  });

  it("TopologyMapScreen_EditClickAfterAResize_SelectsAtOnce", async () => {
    const user = userEvent.setup();
    const { container } = renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: /^shop-web,/ }));
    const corner = container.querySelector('[data-handle="se"]') as HTMLElement;
    fireEvent.pointerDown(corner, { pointerId: 1, button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(corner, { pointerId: 1, clientX: 140, clientY: 120 });
    fireEvent.pointerUp(corner, { pointerId: 1, clientX: 140, clientY: 120 });

    await user.click(card("orders-api"));
    expect(card("orders-api")).toHaveAttribute("aria-pressed", "true");
  });

  it("TopologyMapScreen_EditBoxDrawnInsideAZone_SelectsTheBlocksItCatches", async () => {
    const { container } = renderAt("/topology/production?edit=1");

    await screen.findByRole("button", { name: /^shop-web,/ });
    const zone = container.querySelector('[data-zone="app"]') as HTMLElement;
    fireEvent.pointerDown(zone, { pointerId: 1, button: 0, clientX: 540, clientY: 50 });
    fireEvent.pointerMove(zone, { pointerId: 1, clientX: 740, clientY: 300 });
    fireEvent.pointerUp(zone, { pointerId: 1, clientX: 740, clientY: 300 });

    expect(screen.getByRole("heading", { name: "2 selected" })).toBeInTheDocument();
  });

  it("TopologyMapScreen_EditUndoADuplicate_LetsTheGoneCopiesGo", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: /^shop-web,/ }));
    await user.keyboard("{Shift>}");
    await user.click(card("orders-api"));
    await user.keyboard("{/Shift}");
    await user.keyboard("{Control>}d{/Control}");
    expect(screen.getAllByRole("button", { name: /^shop-web,/ })).toHaveLength(2);

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("group", { name: "What is selected" })).toHaveTextContent("Nothing selected");
  });

  it("TopologyMapScreen_EditNeighboursAfterDismissing_BringsNothingBack", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1&review=1");

    await user.click(await screen.findByRole("button", { name: "Dismiss shop-web to catalog-api" }));
    fireEvent.contextMenu(card("shop-web"), { clientX: 100, clientY: 100 });
    await user.click(screen.getByRole("menuitem", { name: "Bring in its neighbours" }));

    expect(screen.queryByRole("button", { name: /^catalog-api,/ })).toBeNull();
  });

  it("TopologyMapScreen_EditSaveRefusedAsChanged_SaysSoAndKeepsTheDraft", async () => {
    const user = userEvent.setup();
    vi.mocked(api.saveTopologyMap).mockRejectedValue(new ApiError(409, "Changed"));
    renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: /^shop-web,/ }));
    await user.keyboard("{ArrowDown}");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The map changed since you opened it.");
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("edit=1");
  });

  it("TopologyMapScreen_EditUnnamedBlock_IsNotSent", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: /^shop-web,/ }));
    await user.clear(screen.getByRole("textbox", { name: "Name" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("A block needs a name.");
    expect(api.saveTopologyMap).not.toHaveBeenCalled();
  });

  it("TopologyMapScreen_Phone_ListsTheBlocksByZone", async () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query.includes("max-width: 719px"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;

    try {
      renderAt("/topology/production?edit=1");

      const zone = await screen.findByRole("region", { name: "App tier" });
      expect(within(zone).getByRole("button", { name: /^orders-api/ })).toHaveTextContent("Critical");
      expect(within(zone).getByRole("button", { name: /reads orders-db · 6.2% err/ })).toBeInTheDocument();
      expect(screen.getByText("Editing needs a wider screen than a phone's.")).toBeInTheDocument();
      expect(screen.queryByRole("toolbar")).toBeNull();
    } finally {
      window.matchMedia = matchMedia;
    }
  });
});

describe("TopologyMapScreen after review", () => {
  it("TopologyMapScreen_SaveRefusedAsANameClash_SaysTheServersWordsAndKeepsEditing", async () => {
    const user = userEvent.setup();
    vi.mocked(api.saveTopologyMap).mockRejectedValue(
      new ApiError(400, "A map is already called 'Payments'. Give this one a name of its own."),
    );
    renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: /^shop-web,/ }));
    await user.keyboard("{ArrowDown}");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("A map is already called 'Payments'.");
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    expect(card("shop-web")).toHaveStyle({ top: "72px" });
  });

  it("TopologyMapScreen_ReloadAfterAConflictAtTheSameVersion_EditsAgain", async () => {
    const user = userEvent.setup();
    vi.mocked(api.saveTopologyMap).mockRejectedValue(new ApiError(409, "Changed"));
    renderAt("/topology/production?edit=1");

    await user.click(await screen.findByRole("button", { name: /^shop-web,/ }));
    await user.keyboard("{ArrowDown}");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(await screen.findByRole("button", { name: "Reload" }));

    // The server answers the same version again: the draft still starts from it.
    expect(await screen.findByRole("toolbar", { name: "Edit the map" })).toBeInTheDocument();
    expect(card("shop-web")).toHaveStyle({ top: "64px" });
  });

  it("TopologyMapScreen_BackWithUnsavedChangesAndNo_KeepsTheDraft", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);

    try {
      renderAt("/topology/production");

      await user.click(await screen.findByRole("button", { name: "Edit" }));
      await user.click(card("shop-web"));
      await user.keyboard("{ArrowDown}");
      await user.click(screen.getByRole("button", { name: "Browser back" }));

      expect(confirm).toHaveBeenCalled();
      await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("edit=1"));
      expect(screen.getByRole("toolbar", { name: "Edit the map" })).toBeInTheDocument();
      expect(card("shop-web")).toHaveStyle({ top: "72px" });
      expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    } finally {
      confirm.mockRestore();
    }
  });

  it("TopologyMapScreen_BackWithUnsavedChangesAndYes_DropsTheDraft", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);

    try {
      renderAt("/topology/production");

      await user.click(await screen.findByRole("button", { name: "Edit" }));
      await user.click(card("shop-web"));
      await user.keyboard("{ArrowDown}");
      await user.click(screen.getByRole("button", { name: "Browser back" }));

      expect(confirm).toHaveBeenCalled();
      await waitFor(() => expect(screen.queryByRole("toolbar")).toBeNull());
      expect(card("shop-web")).toHaveStyle({ top: "64px" });
    } finally {
      confirm.mockRestore();
    }
  });

  it("TopologyMapScreen_BackWithNoChanges_DoesNotAsk", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm");

    try {
      renderAt("/topology/production");

      await user.click(await screen.findByRole("button", { name: "Edit" }));
      await user.click(screen.getByRole("button", { name: "Browser back" }));

      await waitFor(() => expect(screen.queryByRole("toolbar")).toBeNull());
      expect(confirm).not.toHaveBeenCalled();
    } finally {
      confirm.mockRestore();
    }
  });

  it("TopologyMapScreen_AddSuggestionWhileEditing_DrawsItLeavesTheListAndSavesWithTheDraft", async () => {
    const user = userEvent.setup();
    renderAt("/topology/production?edit=1&review=1");

    const side = await screen.findByRole("complementary", { name: "Suggestions" });
    await user.click(within(side).getByRole("button", { name: "Add shop-web to catalog-api" }));

    // Added to the draft: gone from the list, said in words, and on the map before it is saved.
    expect(within(side).queryByRole("button", { name: "Add shop-web to catalog-api" })).toBeNull();
    expect(screen.getByText("shop-web → catalog-api is drawn. Save keeps it.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^catalog-api,/ })).toBeInTheDocument();
    expect(api.saveTopologyMap).not.toHaveBeenCalled();

    // Undo takes it back to the list, and the page no longer says it is drawn.
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(within(side).getByRole("button", { name: "Add shop-web to catalog-api" })).toBeInTheDocument();
    expect(screen.queryByText("shop-web → catalog-api is drawn. Save keeps it.")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Redo" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    const sent = vi.mocked(api.saveTopologyMap).mock.calls[0]?.[0];
    expect(sent?.blocks.filter((block) => block.link === "service:production:catalog-api")).toHaveLength(1);
  });

  it("TopologyMapScreen_AddSuggestionTwiceQuickly_SavesOnce", async () => {
    let finish: (map: TopologyMapDocument) => void = () => undefined;
    vi.mocked(api.saveTopologyMap).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    renderAt("/topology/production?review=1");

    const side = await screen.findByRole("complementary", { name: "Suggestions" });
    const add = within(side).getByRole("button", { name: "Add payments-api to orders-db" });
    fireEvent.click(add);
    fireEvent.click(add);
    fireEvent.click(within(side).getByRole("button", { name: "Dismiss shop-web to catalog-api" }));

    expect(api.saveTopologyMap).toHaveBeenCalledTimes(1);
    expect(add).toBeDisabled();

    finish({ ...productionMap, version: 4 });
    await waitFor(() => expect(add).toBeEnabled());
  });
});
