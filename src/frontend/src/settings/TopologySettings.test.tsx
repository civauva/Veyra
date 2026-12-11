import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import type { TopologyCatalog } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { shopCatalog, shopNodes, shopSeen } from "../topology/testTopology";
import { adminAccess, sessionWith, settingsViewerAccess } from "../users/testAccess";
import { TopologySettings } from "./TopologySettings";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: { topologyCatalog: vi.fn(), saveTopologyCatalog: vi.fn(), topology: vi.fn() },
  };
});

/** The shop's catalog as the server answers it, at version 4. */
const saved: TopologyCatalog = {
  ...shopCatalog,
  version: 4,
  savedBy: "dana@example.com",
  savedAt: "2026-11-30T10:00:00Z",
};

function renderPage(access = adminAccess, role: "Admin" | "Editor" = "Admin") {
  return render(
    <SignedIn session={sessionWith(role, access)}>
      <TopologySettings />
    </SignedIn>,
  );
}

beforeEach(() => {
  vi.mocked(api.topologyCatalog).mockImplementation((_signal, search) =>
    Promise.resolve(
      search
        ? {
            ...saved,
            systems: saved.systems.filter((one) => one.name.toLowerCase().includes(search.toLowerCase())),
          }
        : saved,
    ),
  );
  vi.mocked(api.topology).mockResolvedValue(shopSeen);
  vi.mocked(api.saveTopologyCatalog).mockImplementation((catalog) =>
    Promise.resolve({ ...catalog, version: (catalog.version ?? 0) + 1 }),
  );
});

describe("TopologySettings", () => {
  it("TopologySettings_Systems_ListEachWithItsBlocks", async () => {
    renderPage();

    const shop = await screen.findByRole("textbox", { name: "Name of Shop" });
    const row = shop.closest("tr");

    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByText("7")).toBeInTheDocument();
    expect(screen.getByText(/Version 4, saved by dana@example.com/)).toBeInTheDocument();
  });

  it("TopologySettings_AddRenameRemove_SavesTheDraftWithTheVersionItRead", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("textbox", { name: "Name of Shop" });

    await user.type(screen.getByRole("textbox", { name: "New system's name" }), "Infrastructure");
    await user.click(screen.getByRole("button", { name: "Add system" }));
    const name = screen.getByRole("textbox", { name: "Name of Billing" });
    await user.clear(name);
    await user.type(name, "Payments");
    await user.tab();
    await user.click(screen.getByRole("button", { name: "Remove Shop" }));
    await user.click(screen.getByRole("button", { name: "Save for everyone" }));

    const put = vi.mocked(api.saveTopologyCatalog).mock.calls[0]?.[0];
    expect(put?.version).toBe(4);
    expect(put?.systems.map((one) => one.name)).toEqual(["Payments", "Infrastructure"]);
    expect(put?.systems.find((one) => one.name === "Payments")?.id).toBe("sys-2");
    expect(put?.systems.find((one) => one.name === "Infrastructure")?.id).toMatch(/^sys-[0-9a-f]{12}$/);
    expect(put?.nodes.filter((one) => one.system === "sys-1")).toEqual([]);
    expect(await screen.findByText("No changes")).toBeInTheDocument();
  });

  it("TopologySettings_SomeoneSavedSince_SaysSoAndOffersAReload", async () => {
    const user = userEvent.setup();
    vi.mocked(api.saveTopologyCatalog).mockRejectedValue(
      new ApiError(409, "The topology changed since you opened it: ana@example.com saved it at 2026-11-30 11:00 UTC."),
    );
    renderPage();
    await screen.findByRole("textbox", { name: "Name of Shop" });

    await user.click(screen.getByRole("button", { name: "Remove Shop" }));
    await user.click(screen.getByRole("button", { name: "Save for everyone" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("ana@example.com saved it");
    await user.click(screen.getByRole("button", { name: "Reload" }));

    expect(await screen.findByRole("textbox", { name: "Name of Shop" })).toBeInTheDocument();
  });

  it("TopologySettings_Search_AsksTheServerAndShowsWhatItFound", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("textbox", { name: "Name of Shop" });

    await user.type(screen.getByRole("searchbox", { name: "Search the topology" }), "bill");

    expect(await screen.findByRole("textbox", { name: "Name of Billing" })).toBeInTheDocument();
    await vi.waitFor(() => expect(screen.queryByRole("textbox", { name: "Name of Shop" })).not.toBeInTheDocument());
    expect(api.topologyCatalog).toHaveBeenLastCalledWith(expect.anything(), "bill");
  });

  it("TopologySettings_ObservedOnly_HasNoConnectionsOrCriticality", async () => {
    renderPage();
    await screen.findByRole("textbox", { name: "Name of Shop" });

    // What is drawn by hand is on the topology maps (ADR 0078); here only what sorts and hides what telemetry saw.
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent?.replace(/\d+$/, ""))).toEqual([
      "Systems",
      "Blocks",
      "Hidden",
    ]);
    expect(screen.queryByRole("columnheader", { name: "Criticality" })).not.toBeInTheDocument();
  });

  it("TopologySettings_PutABlockInASystemAndBringOneBack_ChangeTheDraft", async () => {
    const user = userEvent.setup();
    vi.mocked(api.topologyCatalog).mockResolvedValue({
      ...saved,
      nodes: [
        ...saved.nodes,
        { id: "host:production:app-01", system: null, criticality: null, pinned: null, hidden: true },
      ],
    });
    renderPage();
    await screen.findByRole("textbox", { name: "Name of Shop" });

    await user.click(screen.getByRole("tab", { name: /^Blocks/ }));
    expect(screen.queryByRole("columnheader", { name: "Criticality" })).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Pinned" })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Block to put in a system" }), shopNodes.sql01.id);
    await user.selectOptions(screen.getByRole("combobox", { name: "Its system" }), "sys-2");
    await user.click(screen.getByRole("button", { name: "Put it in" }));
    await user.click(screen.getByRole("tab", { name: /^Hidden/ }));
    await user.click(screen.getByRole("button", { name: /^Bring back app-01/ }));
    await user.click(screen.getByRole("button", { name: "Save for everyone" }));

    const put = vi.mocked(api.saveTopologyCatalog).mock.calls[0]?.[0];
    expect(put?.nodes.find((one) => one.id === shopNodes.sql01.id)?.system).toBe("sys-2");
    expect(put?.nodes.some((one) => one.id === "host:production:app-01")).toBe(false);
    // What was declared before stays stored, untouched, for the topology maps grown from it.
    expect(put?.edges).toEqual(saved.edges);
  });

  it("TopologySettings_BlockSameAsAnother_SaysWhichAndCanBeDrawnAgain", async () => {
    const user = userEvent.setup();
    const { catalogDb, ordersDb } = shopNodes;
    vi.mocked(api.topologyCatalog).mockResolvedValue({
      ...saved,
      nodes: [
        ...saved.nodes.filter((one) => one.id !== catalogDb.id),
        { id: catalogDb.id, system: null, criticality: null, pinned: null, hidden: false, sameAs: ordersDb.id },
      ],
    });
    renderPage();
    await screen.findByRole("textbox", { name: "Name of Shop" });

    await user.click(screen.getByRole("tab", { name: /^Blocks/ }));
    const row = screen.getByRole("row", { name: /^catalog-db/ });
    expect(within(row).getByText(/^orders-db/)).toBeVisible();
    await user.click(within(row).getByRole("button", { name: /^Draw catalog-db/ }));
    await user.click(screen.getByRole("button", { name: "Save for everyone" }));

    // ADR 0055: undoing the join leaves nothing set on the block, so its entry goes.
    const put = vi.mocked(api.saveTopologyCatalog).mock.calls[0]?.[0];
    expect(put?.nodes.some((one) => one.id === catalogDb.id)).toBe(false);
  });

  it("TopologySettings_SameAs_JoinsABlockToAnotherOfItsKind", async () => {
    const user = userEvent.setup();
    const { catalogDb, ordersDb } = shopNodes;
    vi.mocked(api.topologyCatalog).mockResolvedValue({
      ...saved,
      nodes: [
        ...saved.nodes.filter((one) => one.id !== catalogDb.id),
        { id: catalogDb.id, system: "sys-1", criticality: null, pinned: null, hidden: false },
      ],
    });
    renderPage();
    await screen.findByRole("textbox", { name: "Name of Shop" });

    await user.click(screen.getByRole("tab", { name: /^Blocks/ }));
    const same = screen.getByRole("combobox", { name: /^catalog-db.* is the same as$/ });
    // ADR 0055: a database can only be another database.
    expect(
      within(same)
        .getAllByRole("option")
        .map((one) => one.textContent),
    ).toEqual(["Itself", "orders-db · production"]);
    await user.selectOptions(same, ordersDb.id);
    await user.click(screen.getByRole("button", { name: "Save for everyone" }));

    const put = vi.mocked(api.saveTopologyCatalog).mock.calls[0]?.[0];
    expect(put?.nodes.find((one) => one.id === catalogDb.id)?.sameAs).toBe(ordersDb.id);
  });

  it("TopologySettings_NotAnAdmin_ReadsItWithoutChangingIt", async () => {
    renderPage(settingsViewerAccess, "Editor");

    expect(await screen.findByRole("textbox", { name: "Name of Shop" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save for everyone" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add system" })).not.toBeInTheDocument();
    expect(screen.getByText(/Only Admins change the topology/)).toBeInTheDocument();
  });
});
