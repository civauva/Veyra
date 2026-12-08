import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { TopologyFlow } from "../api/types";
import { DependenciesPanel } from "./DependenciesPanel";
import { focusOf, shopNodes, shopTopology } from "./testTopology";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { topology: vi.fn(), topologyFlow: vi.fn() } };
});

beforeEach(() => {
  vi.mocked(api.topology).mockImplementation((params) =>
    Promise.resolve(focusOf(shopTopology, params.get("focus") ?? "")),
  );
  vi.mocked(api.topologyFlow).mockResolvedValue(ordersToDb);
});

function renderPanel(service = "orders-api") {
  return render(
    <MemoryRouter initialEntries={["/services/orders-api?range=1h"]}>
      <DependenciesPanel id={`service:production:${service}`} name={service} environment="production" />
    </MemoryRouter>,
  );
}

function renderHost(host = "app-01") {
  return render(
    <MemoryRouter initialEntries={[`/hosts/${host}?range=1h`]}>
      <DependenciesPanel id={`host:${host}`} name={host} environment={null} />
    </MemoryRouter>,
  );
}

describe("DependenciesPanel on a host or a database (VEY-125)", () => {
  it("DependenciesPanel_Host_PutsWhatRunsOnItInTheMiddleAndAsksForEveryEnvironment", async () => {
    renderHost();

    const graph = await screen.findByRole("group", { name: "Dependencies of app-01" });

    const [params] = vi.mocked(api.topology).mock.calls[0] ?? [];
    expect(params?.get("focus")).toBe("host:app-01");
    expect(params?.has("environment")).toBe(false);
    expect(within(graph).getByText("RUNS HERE · 2")).toBeInTheDocument();
    expect(within(graph).getByText("CALLS THEM · 2")).toBeInTheDocument();
    // What runs on the host opens its own screen, in the same range.
    expect(within(graph).getByRole("button", { name: /^orders-api,/ })).not.toHaveClass("blast");
    expect(within(graph).getByRole("button", { name: /^storefront-api,/ })).toBeInTheDocument();
    expect(within(graph).getByRole("button", { name: /^shop-web,/ })).toHaveClass("blast");
    // A declared edge no call was seen on names its kind instead of empty figures.
    expect(within(graph).getByText("writes")).toBeInTheDocument();
    expect(within(graph).queryByText("— · —")).toBeNull();
  });

  it("DependenciesPanel_Host_WhatBreaksCountsTheCallersOfEverythingOnIt", async () => {
    renderHost();

    const breaks = await screen.findByRole("region", { name: "What breaks if app-01 fails" });
    expect(within(breaks).getByText("294 calls/s depend on them")).toBeInTheDocument();
    const rows = within(breaks).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("shop-webcalls orders-api, storefront-api");
    expect(rows[2]).toHaveTextContent("api-gatewaycalls orders-api");

    const runs = screen.getByRole("region", { name: "Runs here" });
    expect(within(runs).getByRole("link", { name: /orders-api/ })).toHaveAttribute(
      "href",
      "/services/orders-api?environment=production&range=1h",
    );
  });

  it("DependenciesPanel_HostRunningNothingSeen_SaysSo", async () => {
    renderHost("idle-01");

    expect(
      await screen.findByText("No calls to or from what runs on idle-01 were seen in this range."),
    ).toBeInTheDocument();
  });

  it("DependenciesPanel_Database_FocusesTheServerAsABlock", async () => {
    render(
      <MemoryRouter initialEntries={["/databases/microsoft.sql_server/orders-db?range=1h"]}>
        <DependenciesPanel id={shopNodes.ordersDb.id} name="orders-db" environment="production" />
      </MemoryRouter>,
    );

    const graph = await screen.findByRole("group", { name: "Dependencies of orders-db" });
    expect(within(graph).getByText("THIS BLOCK")).toBeInTheDocument();
    expect(within(graph).getByText("CALLS IT · 3")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "What breaks if orders-db fails" })).toBeInTheDocument();
  });

  it("DependenciesPanel_BlockWithoutItsEnvironment_DrawsTheOneTheServerFound", async () => {
    render(
      <MemoryRouter initialEntries={["/databases/microsoft.sql_server/orders-db?range=1h"]}>
        <DependenciesPanel id="database::orders-db" name="orders-db" environment={null} />
      </MemoryRouter>,
    );

    const graph = await screen.findByRole("group", { name: "Dependencies of orders-db" });
    expect(within(graph).getByText("THIS BLOCK")).toBeInTheDocument();
    expect(within(graph).getByRole("img", { name: /^orders-db,/ })).toBeInTheDocument();
  });
});

describe("DependenciesPanel", () => {
  it("DependenciesPanel_Service_ReadsItsFocusInItsEnvironment", async () => {
    renderPanel();

    await screen.findByRole("group", { name: "Dependencies of orders-api" });

    const [params] = vi.mocked(api.topology).mock.calls[0] ?? [];
    expect(params?.get("focus")).toBe(shopNodes.orders.id);
    expect(params?.get("environment")).toBe("production");
    expect(screen.getByRole("button", { name: "What Dependencies means" })).toBeInTheDocument();
  });

  it("DependenciesPanel_Graph_PutsCallersLeftAndWhatItCallsRight", async () => {
    renderPanel();

    const graph = await screen.findByRole("group", { name: "Dependencies of orders-api" });
    expect(within(graph).getByText("CALLS IT · 2")).toBeInTheDocument();
    expect(within(graph).getByText("THIS SERVICE")).toBeInTheDocument();
    expect(within(graph).getByText("IT CALLS · 3")).toBeInTheDocument();
    expect(within(graph).getByText("2 HOPS DOWN")).toBeInTheDocument();
    expect(within(graph).getByText("⚠ Would break if")).toBeInTheDocument();
    expect(within(graph).getByText("140/s · 6.2%")).toBeInTheDocument();
    expect(within(graph).getByText("p95 1.2s")).toBeInTheDocument();
    // Callers are tinted: they are the blast radius.
    expect(within(graph).getByRole("button", { name: /^shop-web,/ })).toHaveClass("blast");
    expect(within(graph).getByRole("button", { name: /^orders-db,/ })).not.toHaveClass("blast");
    // The block itself is a picture, not a button: its own screen is where the panel is.
    expect(within(graph).getByRole("img", { name: /^orders-api,/ })).toBeInTheDocument();
  });

  it("DependenciesPanel_WhatBreaks_ListsTheBlastRadiusWithItsPaths", async () => {
    renderPanel();

    const breaks = await screen.findByRole("region", { name: "What breaks if orders-api fails" });
    expect(within(breaks).getByText("1 browser app")).toBeInTheDocument();
    expect(within(breaks).getByText("1 entry")).toBeInTheDocument();
    expect(within(breaks).getByText("84 calls/s depend on it")).toBeInTheDocument();
    const rows = within(breaks).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("shop-webcalls it directly460.4%");
    expect(rows[2]).toHaveTextContent("api-gatewaycalls it directly383.9%");
    expect(within(breaks).getByRole("link", { name: "shop-web" })).toHaveAttribute(
      "href",
      "/services/shop-web?environment=production&range=1h",
    );
  });

  it("DependenciesPanel_Phone_ListsEachSideWithItsFigures", async () => {
    renderPanel();

    const calls = await screen.findByRole("region", { name: "Calls it" });
    expect(within(calls).getByRole("link", { name: /api-gateway/ })).toHaveTextContent("38/s · 3.9% · p95 1.9s");
    const called = screen.getByRole("region", { name: "It calls" });
    expect(within(called).getByRole("link", { name: /orders-db/ })).toHaveTextContent("140/s · 6.2% · p95 1.2s");
    expect(screen.getByText("⚠ If it fails: 2 blocks would break")).toBeInTheDocument();
  });

  it("DependenciesPanel_NoCallsSeen_SaysSo", async () => {
    renderPanel("quiet-api");

    expect(await screen.findByText("No calls to or from quiet-api were seen in this range.")).toBeInTheDocument();
  });
});

/** orders-api's calls to orders-db as the server answers the line (ADR 0069). */
const ordersToDb: TopologyFlow = {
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
  before: { calls: 480_000, errors: 4_800, p95Ms: 240 },
  steps: [
    { start: "2026-11-30T09:58:00Z", calls: 8400, errors: 120, p95Ms: 300 },
    { start: "2026-11-30T09:59:00Z", calls: 8400, errors: 900, p95Ms: 1400 },
  ],
  failed: [
    {
      start: "2026-11-30T09:59:00Z",
      traceId: "trace-1",
      spanId: "span-1",
      durationMs: 5000,
      failed: true,
      name: "SELECT orders",
      route: "POST /orders",
      status: "timeout",
      message: "Execution Timeout Expired",
    },
  ],
  slowest: [],
};

/** Says where the panel's address is, so a test can see what the selection put there. */
function Where() {
  const location = useLocation();

  return <output aria-label="address">{location.search}</output>;
}

describe("DependenciesPanel selection (VEY-214)", () => {
  function renderWithAddress() {
    return render(
      <MemoryRouter initialEntries={["/services/orders-api?range=1h"]}>
        <DependenciesPanel id="service:production:orders-api" name="orders-api" environment="production" />
        <Where />
      </MemoryRouter>,
    );
  }

  it("DependenciesPanel_ClickABlock_SelectsItAndShowsItsDetailsUnderTheMap", async () => {
    renderWithAddress();

    const graph = await screen.findByRole("group", { name: "Dependencies of orders-api" });
    fireEvent.click(within(graph).getByRole("button", { name: /^orders-db,/ }));

    const details = await screen.findByRole("region", { name: /orders-db/ });
    expect(details).toHaveClass("topo-details-block");
    expect(screen.getByLabelText("address")).toHaveTextContent("dep=database");
    // The line between the two is read for the figures, in the panel's environment.
    const [params] = vi.mocked(api.topologyFlow).mock.calls[0] ?? [];
    expect(params?.get("environment")).toBe("production");
    // Opening it is one step away: the ↗ on its card and the button under the map.
    expect(within(details).getByRole("link", { name: /Open orders-db/ })).toBeInTheDocument();
  });

  it("DependenciesPanel_ClickALine_ShowsTheFlowWithItsFailedCalls", async () => {
    renderWithAddress();

    const graph = await screen.findByRole("group", { name: "Dependencies of orders-api" });
    fireEvent.click(within(graph).getByRole("button", { name: /^orders-api calls orders-db/ }));

    const flow = await screen.findByRole("region", { name: "Selected flow" });
    expect(screen.getByLabelText("address")).toHaveTextContent("depFlow=");
    expect(await within(flow).findByText("Execution Timeout Expired")).toBeInTheDocument();
    expect(within(flow).getByRole("link", { name: /POST \/orders/ })).toHaveAttribute(
      "href",
      expect.stringContaining("/traces/trace-1"),
    );
  });

  it("DependenciesPanel_EscapeOrClose_LetsTheSelectionGo", async () => {
    renderWithAddress();

    const graph = await screen.findByRole("group", { name: "Dependencies of orders-api" });
    fireEvent.click(within(graph).getByRole("button", { name: /^orders-api calls orders-db/ }));
    await screen.findByRole("region", { name: "Selected flow" });

    fireEvent.keyDown(graph, { key: "Escape" });

    expect(screen.queryByRole("region", { name: "Selected flow" })).toBeNull();
    expect(screen.getByLabelText("address")).not.toHaveTextContent("depFlow");
  });
});
