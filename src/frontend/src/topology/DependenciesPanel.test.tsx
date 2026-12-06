import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { DependenciesPanel } from "./DependenciesPanel";
import { focusOf, shopNodes, shopTopology } from "./testTopology";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { topology: vi.fn() } };
});

beforeEach(() => {
  vi.mocked(api.topology).mockImplementation((params) =>
    Promise.resolve(focusOf(shopTopology, params.get("focus") ?? "")),
  );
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
