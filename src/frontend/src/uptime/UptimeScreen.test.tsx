import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import type { AccessSummary, Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { adminAccess, sessionWith } from "../users/testAccess";
import { CheckScreen } from "./CheckScreen";
import { shopCheck, shopDetail, shopOutages, shopResults, uptimeList } from "./testUptime";
import { UptimeScreen } from "./UptimeScreen";
import { fromMenu } from "../ui/wayBack";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      uptimeChecks: vi.fn(),
      uptimeCheck: vi.fn(),
      uptimeOutages: vi.fn(),
      uptimeResults: vi.fn(),
      createCheck: vi.fn(),
      updateCheck: vi.fn(),
      deleteCheck: vi.fn(),
      homeEnvironments: vi.fn(),
      // The strip is a guide; without a summary the page still offers every area.
      thingSummary: vi.fn(() => Promise.reject(new Error("No summary in this test."))),
    },
  };
});

/** A person whose teams open Uptime to view only. */
const readerAccess: AccessSummary = { ...adminAccess, isAdmin: false, areas: { uptime: "view" } };

/** A person whose teams open Uptime to edit. */
const editorAccess: AccessSummary = { ...adminAccess, isAdmin: false, areas: { uptime: "edit" } };

function renderAt(path: string, session: Session = sessionWith("Editor", editorAccess)) {
  render(
    <SignedIn session={session}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/checks" element={<UptimeScreen />} />
          <Route path="/checks/:id/:area?" element={<CheckScreen />} />
        </Routes>
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.uptimeChecks).mockResolvedValue(uptimeList);
  vi.mocked(api.uptimeCheck).mockResolvedValue(shopDetail);
  vi.mocked(api.uptimeOutages).mockResolvedValue(shopOutages);
  vi.mocked(api.uptimeResults).mockResolvedValue(shopResults);
  vi.mocked(api.homeEnvironments).mockResolvedValue({ all: null, environments: [] });
});

describe("UptimeScreen", () => {
  it("UptimeScreen_Checks_ListDownFirstWithTheirStateUptimeAndResponse", async () => {
    renderAt("/checks");

    const list = await screen.findByRole("region", { name: "Checks" });
    const rows = within(list).getAllByRole("row").slice(1);

    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent("Down");
    expect(rows[0]).toHaveTextContent("Shop");
    expect(rows[0]).toHaveTextContent("Status 503, expected 200-399");
    expect(rows[0]).toHaveTextContent("99.17%");
    expect(rows[3]).toHaveTextContent("Spooler on win-01");
    expect(
      within(screen.getByRole("region", { name: "Figures" })).getByRole("button", {
        name: "Show the checks that are down",
      }),
    ).toHaveTextContent("1");
  });

  it("UptimeScreen_Filters_SitInTheChecksCardUnderOneSentenceHead", async () => {
    renderAt("/checks");

    const list = await screen.findByRole("region", { name: "Checks" });
    expect(within(list).getByRole("searchbox", { name: "Find a check" })).toBeVisible();
    expect(within(list).getByRole("group", { name: "State" })).toBeVisible();
    const head = screen.getByRole("heading", { level: 1, name: /Uptime checks/ }).closest("header");
    expect(head).toHaveClass("screen-head");
    expect(head?.querySelector("p")?.textContent).toMatch(/^[^.]+\.$/);
  });

  it("UptimeScreen_DownFigure_AsksTheServerForTheDownChecks", async () => {
    const user = userEvent.setup();
    renderAt("/checks");

    await user.click(await screen.findByRole("button", { name: "Show the checks that are down" }));

    await waitFor(() =>
      expect(api.uptimeChecks).toHaveBeenLastCalledWith(expect.objectContaining({ state: "down" }), expect.anything()),
    );
  });

  it("UptimeScreen_Reader_CannotAddButAnEditorAddsACheck", async () => {
    renderAt("/checks", sessionWith("Viewer", readerAccess));
    await screen.findByRole("region", { name: "Checks" });

    expect(screen.queryByRole("button", { name: "Add a check" })).not.toBeInTheDocument();
  });

  it("CheckEditor_NewTcpCheck_IsSentWithItsSettings", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createCheck).mockResolvedValue({ ...shopCheck, kind: "tcp" });
    renderAt("/checks");

    await user.click(await screen.findByRole("button", { name: "Add a check" }));
    const panel = screen.getByRole("dialog", { name: "Add a check" });
    await user.click(within(panel).getByLabelText("TCP port"));
    await user.type(within(panel).getByLabelText("Name"), "Orders database");
    await user.type(within(panel).getByLabelText("Host and port"), "db-01:5432");
    await user.click(within(panel).getByRole("button", { name: "Add the check" }));

    await waitFor(() =>
      expect(api.createCheck).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "tcp",
          name: "Orders database",
          target: "db-01:5432",
          environment: "production",
          intervalSeconds: 60,
          failuresToDown: 2,
        }),
      ),
    );
  });

  it("CheckEditor_FieldRefused_SaysWhyBesideIt", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createCheck).mockRejectedValue(
      new ApiError(400, "Some of the check's fields need a change.", {
        errors: { target: ["Give a host and a port, such as db-01:5432."] },
      }),
    );
    renderAt("/checks");

    await user.click(await screen.findByRole("button", { name: "Add a check" }));
    const panel = screen.getByRole("dialog", { name: "Add a check" });
    await user.click(within(panel).getByLabelText("TCP port"));
    await user.type(within(panel).getByLabelText("Name"), "Db");
    await user.type(within(panel).getByLabelText("Host and port"), "db-01");
    await user.click(within(panel).getByRole("button", { name: "Add the check" }));

    expect(await within(panel).findByText("Give a host and a port, such as db-01:5432.")).toBeVisible();
    expect(within(panel).getByLabelText("Host and port")).toHaveAccessibleDescription(
      "Give a host and a port, such as db-01:5432.",
    );
  });

  it("CheckEditor_WindowsService_AsksForTheServiceAndNoInterval", async () => {
    const user = userEvent.setup();
    renderAt("/checks");

    await user.click(await screen.findByRole("button", { name: "Add a check" }));
    const panel = screen.getByRole("dialog", { name: "Add a check" });
    await user.click(within(panel).getByLabelText("Windows service on a host"));
    await user.type(within(panel).getByLabelText("Host"), "win-01");

    expect(within(panel).getByLabelText("Windows service name")).toBeVisible();
    expect(within(panel).queryByLabelText("Every (s)")).not.toBeInTheDocument();
    expect(within(panel).getByRole("group", { name: "Watches" })).toHaveTextContent("Its host, win-01");
  });

  it("CheckEditor_WatchesAService_IsSentWithTheCheck", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createCheck).mockResolvedValue(shopCheck);
    renderAt("/checks");

    await user.click(await screen.findByRole("button", { name: "Add a check" }));
    const panel = screen.getByRole("dialog", { name: "Add a check" });
    await user.type(within(panel).getByLabelText("Name"), "Shop");
    await user.type(within(panel).getByLabelText("Web address"), "https://shop.example.com/health");
    const watches = within(panel).getByRole("group", { name: "Watches" });
    await user.click(within(watches).getByLabelText("A service"));
    await user.type(within(watches).getByLabelText("Service name"), "shop-web");
    await user.click(within(panel).getByRole("button", { name: "Add the check" }));

    await waitFor(() =>
      expect(api.createCheck).toHaveBeenCalledWith(
        expect.objectContaining({ watches: { kind: "service", name: "shop-web" } }),
      ),
    );
  });

  it("UptimeScreen_AddFromAServicesPage_OpensTheEditorWatchingIt", async () => {
    renderAt("/checks?add=service:shop-web");

    const panel = await screen.findByRole("dialog", { name: "Add a check" });
    const watches = within(panel).getByRole("group", { name: "Watches" });

    expect(within(watches).getByLabelText("A service")).toBeChecked();
    expect(within(watches).getByLabelText("Service name")).toHaveValue("shop-web");
  });

  it("UptimeScreen_Row_SaysWhatTheCheckWatches", async () => {
    renderAt("/checks");

    const list = await screen.findByRole("region", { name: "Checks" });

    expect(within(list).getAllByRole("row")[1]).toHaveTextContent("watches shop-web");
  });
});

describe("CheckScreen", () => {
  it("CheckScreen_DownCheck_SaysWhatItFoundAndHowToFixIt", async () => {
    renderAt(`/checks/${shopCheck.id}`);

    const needs = await screen.findByRole("region", { name: "What needs you" });

    expect(needs).toHaveTextContent("Status 503, expected 200-399");
    expect(within(needs).getAllByRole("listitem").length).toBeGreaterThan(1);
    expect(within(needs).getByRole("link", { name: "What the uptime rule means" })).toHaveAttribute(
      "href",
      expect.stringContaining("/alerts/rules/uptime-down"),
    );
    expect(screen.getByRole("region", { name: "Response time" })).toBeVisible();
  });

  it("CheckScreen_SimpleView_NeverAsksForTheAdvancedParts", async () => {
    renderAt(`/checks/${shopCheck.id}`);

    await screen.findByRole("region", { name: "Figures" });

    expect(api.uptimeOutages).not.toHaveBeenCalled();
    expect(api.uptimeResults).not.toHaveBeenCalled();
  });

  it("CheckScreen_AdvancedView_ListsOutagesAndRecentRunsInTheirAreas", async () => {
    const user = userEvent.setup();
    localStorage.setItem("veyra.view", "advanced");
    renderAt(`/checks/${shopCheck.id}`);

    const areas = await screen.findByRole("navigation", { name: "Areas" });
    await user.click(within(areas).getByRole("link", { name: "Outages" }));
    const outages = await screen.findByRole("region", { name: "Outages" });
    expect(await within(outages).findByText("still down")).toBeVisible();
    expect(api.uptimeResults).not.toHaveBeenCalled();

    await user.click(within(screen.getByRole("navigation", { name: "Areas" })).getByRole("link", { name: "Runs" }));
    expect(
      await within(await screen.findByRole("region", { name: "Recent runs" })).findAllByText("Failed"),
    ).toHaveLength(2);
  });

  it("CheckScreen_Now_HasItsPinAndTheStripOfItsAreas", async () => {
    renderAt(`/checks/${shopCheck.id}`);

    expect(await screen.findByRole("button", { name: "Pin" })).toHaveAttribute("aria-pressed", "false");
    const areas = screen.getByRole("navigation", { name: "Areas" });
    expect(within(areas).getByRole("link", { name: "Now" })).toHaveAttribute("aria-current", "page");
    expect(within(areas).getByRole("link", { name: "Outages" }).closest("li")).toHaveClass("advanced-only");
  });

  it("CheckScreen_Pause_SendsTheCheckSwitchedOff", async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateCheck).mockResolvedValue({ ...shopCheck, enabled: false, state: "paused" });
    renderAt(`/checks/${shopCheck.id}`);

    await user.click(await screen.findByRole("button", { name: "Pause" }));

    expect(api.updateCheck).toHaveBeenCalledWith(
      shopCheck.id,
      expect.objectContaining({ enabled: false, watches: { kind: "service", name: "shop-web" } }),
    );
  });

  it("CheckScreen_WatchesAService_LinksToItsPage", async () => {
    renderAt(`/checks/${shopCheck.id}`);

    const link = await screen.findByRole("link", { name: "shop-web" });

    expect(link).toHaveAttribute("href", expect.stringContaining("/services/shop-web?environment=production"));
  });
});

describe("The only check (VEY-202)", () => {
  it("UptimeScreen_OneCheckFromTheMenu_OpensIt", async () => {
    vi.mocked(api.uptimeChecks).mockResolvedValue({ checks: [shopCheck], up: 0, down: 1, waiting: 0, paused: 0 });
    render(
      <SignedIn session={{ ...sessionWith("Editor", editorAccess), openOnlyItem: true }}>
        <MemoryRouter initialEntries={[{ pathname: "/checks", state: fromMenu }]}>
          <Routes>
            <Route path="/checks" element={<UptimeScreen />} />
            <Route path="/checks/:id/:area?" element={<CheckScreen />} />
          </Routes>
        </MemoryRouter>
      </SignedIn>,
    );

    expect(await screen.findByRole("heading", { level: 1, name: shopCheck.name })).toBeVisible();
  });
});
