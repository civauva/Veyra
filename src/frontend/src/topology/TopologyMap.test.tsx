import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { focusOf, shopNodes, shopTopology } from "./testTopology";
import { TopologyMap } from "./TopologyMap";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { topology: vi.fn(), topologyFlow: vi.fn() } };
});

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.topology).mockImplementation((params) => {
    const focus = params.get("focus");

    return Promise.resolve(focus ? focusOf(shopTopology, focus) : shopTopology);
  });
});

function renderMap() {
  return render(
    <MemoryRouter initialEntries={["/?range=1h"]}>
      <TopologyMap />
    </MemoryRouter>,
  );
}

/** A block's card on the map, by its name. */
function card(name: string): HTMLElement {
  return screen.getByRole("button", { name: new RegExp(`^${name.replace(".", "\\.")},`) });
}

describe("TopologyMap", () => {
  it("TopologyMap_Answer_DrawsEveryBlockAndEdgeWithTheirFigures", async () => {
    const { container } = renderMap();

    await screen.findByRole("button", { name: /^orders-api,/ });

    // By system, every block is a card in its system's frame, and the hosts' cards say what runs on them.
    expect(container.querySelectorAll("[data-node]")).toHaveLength(shopTopology.nodes.length);
    expect(container.querySelectorAll("[data-edge]")).toHaveLength(
      shopTopology.edges.filter((edge) => edge.kind !== "runs-on").length,
    );
    // One frame per group of the arrangement, shared with the city, in place of the column headings (VEY-224).
    expect(container.querySelector('[data-frame="group:sys-1"]')).toHaveTextContent(/^Shop 7 blocks/);
    expect(container.querySelector('[data-frame="group:sys-2"]')).toHaveTextContent(/^Billing 3 blocks/);
    expect(container.querySelector('[data-frame="group:none"]')).toHaveTextContent(/^No system 3 blocks/);
    expect(screen.getByText("140/s · 6.2% err")).toBeInTheDocument();
    expect(screen.getByText("12/s · 2.1%")).toBeInTheDocument();
    expect(screen.getByText("reads")).toBeInTheDocument();
    expect(within(card("orders-api")).getByText("p95 1.84s · 4.2%")).toHaveClass("topo-sub", "warn");
    expect(within(card("catalog-db")).getByText("400 calls/s")).toBeInTheDocument();
    expect(container.querySelector('[data-edge$="->service:production:orders-api"].failing')).toBeNull();
    expect(container.querySelector(`[data-edge="${shopNodes.orders.id}->${shopNodes.ordersDb.id}"]`)).toHaveClass(
      "failing",
    );
    expect(within(card("app-01")).getByText("2 blocks run here")).toBeInTheDocument();
  });

  it("TopologyMap_GroupByHost_FramesTheHostsWithBlocksOnThem", async () => {
    const user = userEvent.setup();
    const { container } = renderMap();

    await user.click(await screen.findByRole("button", { name: "host" }));

    expect(container.querySelectorAll("[data-node]")).toHaveLength(shopTopology.nodes.length - 2);
    expect(screen.getByRole("button", { name: "app-01, host" })).toBeInTheDocument();
    expect(container.querySelectorAll(".topo-edge.runs-on")).toHaveLength(0);
  });

  it("TopologyMap_GroupByEnvironment_ShowsTheHostsAndWhatRunsOnThem", async () => {
    const user = userEvent.setup();
    const { container } = renderMap();

    await user.click(await screen.findByRole("button", { name: "environment" }));

    expect(container.querySelectorAll("[data-node]")).toHaveLength(shopTopology.nodes.length);
    expect(container.querySelectorAll("[data-edge]")).toHaveLength(shopTopology.edges.length);
    expect(container.querySelectorAll(".topo-edge.runs-on")).toHaveLength(4);
  });

  it("TopologyMap_Select_OpensTheSidePanel", async () => {
    const user = userEvent.setup();
    renderMap();

    await user.click(await screen.findByRole("button", { name: /^orders-api,/ }));

    const side = screen.getByRole("complementary", { name: "Selected block" });
    expect(within(side).getByRole("heading", { name: "orders-api" })).toBeInTheDocument();
    expect(within(side).getByText("Service · app-01 · production")).toBeInTheDocument();
    expect(within(side).getByText("84/s")).toBeInTheDocument();
    expect(within(side).getByText("4.2%")).toBeInTheDocument();
    expect(within(side).getByText("1.84s")).toBeInTheDocument();
    expect(within(side).getByRole("link", { name: /1 critical open on orders-api/ })).toHaveAttribute(
      "href",
      "/alerts?state=open&q=orders-api&range=1h",
    );
    const upstream = within(side).getByRole("region", { name: "Upstream · calls it" });
    expect(within(upstream).getByRole("button", { name: /shop-web/ })).toHaveTextContent("46/s · 0.4%");
    expect(within(upstream).getByRole("button", { name: /api-gateway/ })).toHaveTextContent("38/s · 3.9%");
    const downstream = within(side).getByRole("region", { name: "Downstream · it calls" });
    expect(within(downstream).getByRole("button", { name: /orders-db/ })).toHaveTextContent("140/s · 6.2% err");
    expect(await within(downstream).findByRole("button", { name: /api\.stripe\.com/ })).toHaveTextContent(
      "via payments-api",
    );
    expect(within(side).getByRole("link", { name: "Open orders-api" })).toHaveAttribute(
      "href",
      "/services/orders-api?environment=production&range=1h",
    );
    expect(within(side).getByRole("link", { name: "Traces" })).toHaveAttribute(
      "href",
      "/explore/traces?q=service%3Aorders-api+environment%3Aproduction&range=1h",
    );
  });

  it("TopologyMap_Select_TintsTheBlastRadiusAndMarksPossibleCauses", async () => {
    const user = userEvent.setup();
    renderMap();

    await user.click(await screen.findByRole("button", { name: /^orders-api,/ }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Blast radius of orders-api: 2 callers · 3 possible causes",
    );
    expect(vi.mocked(api.topology).mock.calls.some(([params]) => params.get("focus") === shopNodes.orders.id)).toBe(
      true,
    );
    expect(card("shop-web")).toHaveClass("blast");
    expect(card("api-gateway")).toHaveClass("blast");
    expect(within(card("shop-web")).getByText("↑ would break")).toBeInTheDocument();
    expect(card("orders-db")).toHaveClass("cause");
    expect(card("api.stripe.com")).toHaveClass("cause");
    expect(within(card("payments-api")).getByText("possible cause")).toBeInTheDocument();
    expect(card("catalog-api")).not.toHaveClass("blast");
    expect(card("catalog-api")).not.toHaveClass("cause");

    await user.click(within(screen.getByRole("status")).getByRole("button", { name: "Clear" }));

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(card("shop-web")).not.toHaveClass("blast");
  });

  it("TopologyMap_BlastRadiusOff_ReadsNoFocusAndTintsNothing", async () => {
    const user = userEvent.setup();
    renderMap();

    await user.click(await screen.findByRole("switch", { name: /Highlight blast radius/ }));
    await user.click(screen.getByRole("button", { name: /^orders-api,/ }));

    expect(screen.getByRole("complementary", { name: "Selected block" })).toHaveTextContent("orders-api");
    expect(vi.mocked(api.topology).mock.calls.every(([params]) => !params.has("focus"))).toBe(true);
    expect(card("shop-web")).not.toHaveClass("blast");
  });

  it("TopologyMap_Find_HighlightsMatchesAndHidesNothing", async () => {
    const user = userEvent.setup();
    const { container } = renderMap();

    await user.type(await screen.findByRole("searchbox", { name: "Find a block" }), "orders");

    expect(screen.getByText("2 found")).toBeInTheDocument();
    expect(card("orders-api")).toHaveClass("found");
    expect(card("orders-db")).toHaveClass("found");
    expect(card("catalog-api")).toHaveClass("dim");
    expect(container.querySelectorAll("[data-node]")).toHaveLength(shopTopology.nodes.length);
  });

  it("TopologyMap_EnterOnAFocusedBlock_SelectsIt", async () => {
    const user = userEvent.setup();
    renderMap();

    const orders = await screen.findByRole("button", { name: /^orders-api,/ });
    expect(orders).toHaveAttribute("tabindex", "0");
    orders.focus();
    await user.keyboard("{Enter}");

    expect(orders).toHaveAttribute("aria-pressed", "true");
    expect(
      within(screen.getByRole("complementary", { name: "Selected block" })).getByRole("heading", {
        name: "orders-api",
      }),
    ).toBeInTheDocument();

    card("catalog-api").focus();
    await user.keyboard(" ");

    await waitFor(() => expect(card("catalog-api")).toHaveAttribute("aria-pressed", "true"));
    expect(orders).toHaveAttribute("aria-pressed", "false");
  });

  it("TopologyMap_SelectHostFrame_ShowsTheGroupWithItsBlocksAndBlastRadius", async () => {
    const user = userEvent.setup();
    renderMap();

    await user.click(await screen.findByRole("button", { name: "host" }));
    const heading = screen.getByRole("button", { name: "app-01, host" });
    await user.click(heading);

    const side = await screen.findByRole("complementary", { name: "Selected group" });
    expect(heading).toHaveAttribute("aria-pressed", "true");
    expect(within(side).getByRole("heading", { name: "app-01" })).toBeInTheDocument();
    expect(within(side).getByText("Host")).toBeInTheDocument();
    const blocks = within(side).getByRole("region", { name: "Blocks" });
    expect(within(blocks).getByRole("button", { name: /storefront/ })).toBeInTheDocument();
    expect(within(blocks).getByRole("button", { name: /orders-api/ })).toBeInTheDocument();
    expect(await screen.findByText(/^Blast radius of app-01:/)).toBeInTheDocument();
    expect(within(side).getByRole("region", { name: "What breaks if it fails" })).toBeInTheDocument();
    expect(within(side).getByRole("link", { name: "Open app-01" })).toHaveAttribute("href", "/hosts/app-01?range=1h");

    await user.click(within(blocks).getByRole("button", { name: /orders-api/ }));

    expect(await screen.findByRole("complementary", { name: "Selected block" })).toBeInTheDocument();
  });

  it("TopologyMap_EnvironmentFrame_SelectsByKeyboard", async () => {
    const user = userEvent.setup();
    renderMap();

    await user.click(await screen.findByRole("button", { name: "environment" }));
    screen.getAllByRole("button", { name: "production, environment" })[0]?.focus();
    await user.keyboard("{Enter}");

    const side = await screen.findByRole("complementary", { name: "Selected group" });
    expect(within(side).getByRole("heading", { name: "production" })).toBeInTheDocument();
    expect(within(side).getByText("Environment")).toBeInTheDocument();

    await user.keyboard("{Escape}");

    expect(await screen.findByRole("complementary", { name: "Selected block" })).toBeInTheDocument();
  });

  it("TopologyMap_SelectALine_ShowsTheFlowInTheSidePanel", async () => {
    vi.mocked(api.topologyFlow).mockResolvedValue({
      edge: "x",
      from: shopNodes.orders,
      to: shopNodes.ordersDb,
      kind: "calls",
      source: "traces",
      criticality: null,
      note: null,
      stepSeconds: 60,
      calls: 504_000,
      errors: 31_248,
      p95Ms: 1200,
      health: "failing",
      before: { calls: 0, errors: 0, p95Ms: null },
      steps: [],
      failed: [],
      slowest: [],
    });
    const user = userEvent.setup();
    renderMap();
    await screen.findByRole("button", { name: /^orders-api,/ });

    // The line's figures are a button in view mode; a click opens the line, not a block.
    await user.click(screen.getByRole("button", { name: /^orders-api calls orders-db/ }));

    const side = await screen.findByRole("complementary", { name: "Selected flow" });
    expect(within(side).getByText("Failing · 6.2%")).toBeInTheDocument();
    const [params] = vi.mocked(api.topologyFlow).mock.calls[0] ?? [];
    expect(params?.get("edge")).toBe(`${shopNodes.orders.id}->${shopNodes.ordersDb.id}`);

    // Selecting a block puts the block back in the side panel.
    await user.click(card("payments-api"));
    expect(screen.queryByRole("complementary", { name: "Selected flow" })).toBeNull();
  });

  it("TopologyMap_SelectedFlow_ShowsEachCallWholeWithAHintAndAResizablePanel", async () => {
    vi.mocked(api.topologyFlow).mockResolvedValue({
      edge: "x",
      from: shopNodes.orders,
      to: shopNodes.ordersDb,
      kind: "calls",
      source: "traces",
      criticality: null,
      note: null,
      stepSeconds: 60,
      calls: 469_810,
      errors: 15,
      p95Ms: 10,
      health: "ok",
      before: { calls: 0, errors: 0, p95Ms: null },
      steps: [],
      failed: [
        {
          start: "2026-12-10T13:40:00Z",
          traceId: "t1",
          spanId: "s1",
          durationMs: 30_012,
          failed: true,
          name: "SELECT [g].[Id] FROM [GeneratorReadings] AS [g] WHERE [g].[SiteId] = @p0",
          route: "api/v1/GeneratorReadings/{siteId}",
          status: "Microsoft.Data.SqlClient.SqlException",
          message: "Execution Timeout Expired. The timeout period elapsed prior to completion of the operation.",
        },
      ],
      slowest: [],
    });
    const user = userEvent.setup();
    renderMap();
    await screen.findByRole("button", { name: /^orders-api,/ });
    await user.click(screen.getByRole("button", { name: /^orders-api calls orders-db/ }));
    const side = await screen.findByRole("complementary", { name: "Selected flow" });

    // The short exception type, the duration, and the message are on the row; the whole of it is its hint.
    const row = await within(side).findByRole("link", { name: /SqlException/ });
    expect(within(row).getByText("SqlException")).toBeInTheDocument();
    expect(within(row).getByText("30s")).toBeInTheDocument();
    expect(within(row).getByText(/Execution Timeout Expired/)).toBeInTheDocument();
    expect(row.getAttribute("title")).toContain("Microsoft.Data.SqlClient.SqlException");
    expect(row.getAttribute("title")).toContain("api/v1/GeneratorReadings/{siteId}");
    expect(row.getAttribute("title")).toContain("[GeneratorReadings]");
    expect(row.getAttribute("title")).toContain("Click to open its trace");
    // Its name is short; the statement and the message are on the card and in its hint, not read twice.
    expect(row).toHaveAccessibleName(
      "Failed call at 13:40, 30s, SqlException, api/v1/GeneratorReadings/{siteId}, open its trace",
    );

    // The panel beside the map can be made wider.
    expect(screen.getByRole("separator", { name: "Resize the side panel" })).toBeInTheDocument();
  });

  it("TopologyMap_Zoom_ScalesTheDrawing", async () => {
    const user = userEvent.setup();
    renderMap();

    const map = await screen.findByRole("group", { name: /^Map of/ });
    const width = Number(map.getAttribute("width"));
    await user.click(screen.getByRole("button", { name: "Zoom in" }));

    expect(screen.getByText("125%")).toBeInTheDocument();
    expect(Number(map.getAttribute("width"))).toBeCloseTo(width * 1.25);
  });

  it("TopologyMap_Failure_SaysWhy", async () => {
    vi.mocked(api.topology).mockRejectedValue(new Error("The server is down"));
    renderMap();

    expect(await screen.findByRole("alert")).toHaveTextContent("The map could not be read: The server is down");
  });
});
