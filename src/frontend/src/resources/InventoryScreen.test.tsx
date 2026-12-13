import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { ResourcePage, ThingCounts, ThingListItem } from "../api/types";
import { InventoryScreen, needWords, seenAgo, thingItemPath } from "./InventoryScreen";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { thingCounts: vi.fn(), thingList: vi.fn() } };
});

const checkout: ThingListItem = {
  id: "service:production:checkout",
  kind: "service",
  name: "checkout",
  label: "checkout",
  detail: null,
  environment: "production",
  health: "Critical",
  silent: false,
  criticals: 1,
  warnings: 1,
  rule: "error-rate",
  area: "routes",
  lastSeen: "2026-12-03T11:59:00Z",
};

const server: ThingListItem = {
  ...checkout,
  id: "database::microsoft.sql_server SQL-01",
  kind: "database",
  name: "microsoft.sql_server SQL-01",
  label: "SQL-01",
  detail: "microsoft.sql_server",
  environment: null,
  health: "Ok",
  criticals: 0,
  warnings: 0,
  rule: null,
  area: null,
};

const counts: ThingCounts = { services: 2, databases: 1, hosts: 0, containers: 0, jobs: 0, checks: null };

function page(items: ThingListItem[]): ResourcePage<ThingCounts, ThingListItem> {
  return { header: counts, items, total: items.length, next: null };
}

beforeEach(() => {
  vi.mocked(api.thingCounts).mockResolvedValue({
    services: 12,
    databases: 3,
    hosts: 9,
    containers: 41,
    jobs: 7,
    checks: null,
  });
  vi.mocked(api.thingList).mockResolvedValue(page([checkout, server]));
  localStorage.setItem("veyra.view", "advanced");
});

afterEach(() => {
  localStorage.clear();
});

function renderAt(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <InventoryScreen />
    </MemoryRouter>,
  );
}

describe("InventoryScreen", () => {
  it("InventoryScreen_Advanced_ListsEveryThingInTheServersOrderEachOpeningItsPage", async () => {
    renderAt("/inventory?range=24h");

    const rows = within(await screen.findByRole("region", { name: "Every thing" }))
      .getAllByRole("row")
      .slice(1);

    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining("checkout"),
      expect.stringContaining("SQL-01"),
    ]);
    const [first, second] = rows as [HTMLElement, HTMLElement];
    expect(within(first).getByRole("link", { name: "checkout" })).toHaveAttribute(
      "href",
      "/services/checkout?environment=production&range=24h",
    );
    expect(within(first).getByRole("link", { name: "Error rate and 1 more" })).toHaveAttribute(
      "href",
      "/services/checkout/routes?environment=production",
    );
    expect(within(second).getByText("SQL Server")).toBeInTheDocument();
  });

  it("InventoryScreen_KindTiles_CountUnderTheFiltersAndNarrowTheListToTheirKind", async () => {
    renderAt("/inventory?health=warning&range=24h");

    const services = await screen.findByRole("link", { name: "Services" });

    expect(services.closest(".rs-figure")).toHaveTextContent("2");
    expect(services).toHaveAttribute("href", "/inventory?health=warning&range=24h&kind=service");
    // A kind the person may not view has no tile.
    expect(screen.queryByRole("link", { name: "Checks" })).not.toBeInTheDocument();
  });

  it("InventoryScreen_FiltersInTheAddress_AreAskedOfTheServer", async () => {
    renderAt("/inventory?kind=host&search=web&health=silent");

    await screen.findByRole("region", { name: "Every thing" });

    expect(vi.mocked(api.thingList).mock.calls[0]?.[0].filters).toEqual({
      kind: "host",
      search: "web",
      health: "silent",
    });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Inventory: Hosts");
  });

  it("InventoryScreen_Health_IsASwitchInTheListsCardAskedOfTheServer", async () => {
    renderAt("/inventory?health=silent");

    const list = await screen.findByRole("region", { name: "Every thing" });
    const health = within(list).getByRole("group", { name: "Health" });
    expect(within(health).getAllByRole("button").map((one) => one.textContent)).toEqual([
      "Any",
      "Needs you",
      "Silent",
      "Healthy",
    ]);
    expect(within(health).getByRole("button", { name: "Silent" })).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(within(health).getByRole("button", { name: "Needs you" }));

    await waitFor(() =>
      expect(vi.mocked(api.thingList).mock.calls.at(-1)?.[0].filters).toEqual({ health: "critical,warning" }),
    );
  });

  it("InventoryScreen_Simple_AsksForWhatNeedsYouAndSaysHowManyMoreAreFine", async () => {
    localStorage.setItem("veyra.view", "simple");
    vi.mocked(api.thingList).mockResolvedValue(page([checkout]));
    renderAt("/inventory");

    expect(await screen.findByText("71 more are fine")).toBeInTheDocument();
    expect(vi.mocked(api.thingList).mock.calls[0]?.[0].filters).toEqual({ health: "critical,warning,silent" });
    expect(screen.getByRole("region", { name: "What needs you" })).toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: /Health/ })).not.toBeInTheDocument();
  });

  it("thingItemPath_FailedJob_OpensItsRuns", () => {
    expect(
      thingItemPath(
        { ...checkout, id: "job:production:am9i", kind: "job", name: "am9i", label: "Nightly sync" },
        "runs",
      ),
    ).toBe("/jobs/am9i/runs");
  });

  it("thingItemPath_KindsWithoutAreas_OpenTheirPageOrListAndWordsReadWell", () => {
    expect(thingItemPath({ ...checkout, id: "host::web-01", kind: "host", environment: null }, "resources")).toBe(
      "/hosts/web-01/resources",
    );
    expect(
      thingItemPath(
        { ...checkout, id: "container::web-01/shop-api", name: "web-01/shop-api", kind: "container" },
        "now",
      ),
    ).toBe("/containers/web-01/shop-api");
    expect(thingItemPath({ ...checkout, id: "container::shop-api", kind: "container" }, "now")).toBe(
      "/containers?search=shop-api",
    );
    expect(needWords({ ...checkout, warnings: 0 })).toBe("Error rate");
    expect(needWords(server)).toBeNull();
    expect(seenAgo("2026-11-09T12:00:00Z", new Date("2026-12-03T12:00:00Z"))).toBe("24 d ago");
    expect(seenAgo("2026-12-03T11:56:00Z", new Date("2026-12-03T12:00:00Z"))).toBe("4 min ago");
  });
});
