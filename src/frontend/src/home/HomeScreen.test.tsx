import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import type { HomeAlert, HomeBlock, HomeSnapshot, HomeStorage } from "../api/types";
import { App } from "../app/App";
import { SessionProvider } from "../session/SessionProvider";
import { clearSnapshot, environmentChoicesOf, stormSnapshot } from "./testSnapshots";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      setupStatus: vi.fn(),
      currentSession: vi.fn(),
      signOut: vi.fn(),
      home: vi.fn(),
      homeEnvironments: vi.fn(),
      searchLogs: vi.fn(),
      summarizeLogs: vi.fn(),
    },
  };
});

const viewer = {
  id: "1",
  email: "viewer@example.com",
  displayName: "Dana Kim",
  role: "Viewer" as const,
  timeZone: null,
  look: { chosen: null, default: "forecast", mayChoose: true },
};

function renderHome() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <SessionProvider>
        <App />
      </SessionProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(api.currentSession).mockResolvedValue(viewer);
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("HomeScreen", () => {
  it("reads the storm like a weather report", async () => {
    vi.mocked(api.home).mockResolvedValue(stormSnapshot);

    renderHome();

    expect(await screen.findByRole("heading", { level: 1, name: "Storm over Services" })).toBeInTheDocument();
    // The hero says whether all is well and points at Needs you, which tells the alerts themselves.
    expect(screen.getByText("1 critical and 1 warning need you. 6 of 8 services are dry.")).toBeVisible();
    expect(screen.getByTestId("hero-ratio")).toHaveTextContent("5.8%");
    expect(screen.getByRole("link", { name: "Alerts" })).toHaveAccessibleDescription("1 critical, 1 warning");
  });

  it("lists alerts numbered, criticals first, with the steps of the selected one", async () => {
    vi.mocked(api.home).mockResolvedValue(stormSnapshot);

    renderHome();

    const pane = await screen.findByRole("region", { name: "Needs you" });
    const alerts = within(pane).getAllByRole("button", { name: /error rate/i });
    expect(alerts.map((alert) => alert.textContent)).toEqual([
      expect.stringMatching(/^1servicepayments-gateway/),
      expect.stringMatching(/^2servicebilling-worker/),
    ]);
    expect(alerts[0]).toHaveAttribute("aria-expanded", "true");
    expect(within(pane).getByRole("link", { name: "Open logs" })).toHaveAttribute(
      "href",
      "/explore/logs?q=service%3Apayments-gateway+AND+level%3E%3Derror",
    );
    expect(within(pane).getByRole("link", { name: "± 1 minute" })).toHaveAttribute(
      "href",
      "/explore/logs?around=2026-11-07T06%3A58%3A00.000Z&q=service%3Apayments-gateway",
    );
  });

  it("lists a host's disk alert with its tag, its days, and a way to the host's metrics", async () => {
    const [critical, warning] = stormSnapshot.alerts as [HomeAlert, HomeAlert];
    const [firstBlock] = stormSnapshot.blocks as [HomeBlock];
    const disk = {
      ...warning,
      id: "alert-disk",
      block: "host:production/web-01",
      service: null,
      kind: "host" as const,
      name: "web-01",
      part: "/",
      rule: "disk-filling" as const,
      value: 9.2,
      threshold: 14,
      windowSeconds: 86_400,
    };
    vi.mocked(api.home).mockResolvedValue({
      ...stormSnapshot,
      alerts: [critical, disk],
      blocks: [
        ...stormSnapshot.blocks,
        { ...firstBlock, id: "host:production/web-01", kind: "host", name: "web-01", health: "Warning" },
      ],
      // The server leaves the alerted disk out of the outlook (VEY-68).
      estate: { ...stormSnapshot.estate, diskOutlook: { filling: [], hosts: 2, allAlerted: true } },
    });
    const user = userEvent.setup();

    renderHome();

    const pane = await screen.findByRole("region", { name: "Needs you" });
    const row = within(pane).getByRole("button", { name: /Disk filling/ });
    expect(row).toHaveTextContent("hostweb-01 · /");
    expect(row).toHaveTextContent("Disk filling · full within 14 days");
    expect(row).toHaveTextContent("9 days");
    await user.click(row);
    expect(within(pane).getByRole("link", { name: "Open metrics" })).toHaveAttribute("href", "/hosts/web-01");
    expect(within(pane).getByText(/when a disk is full within 14 days/)).toBeVisible();
    // An alert is told once: the outlook does not date the disk again.
    expect(within(screen.getByRole("region", { name: "Outlook" })).queryByText(/web-01/)).not.toBeInTheDocument();
  });

  it("keeps the hourly strip to the weather of each hour, without alert notes", async () => {
    const [critical, warning] = stormSnapshot.alerts as [HomeAlert, HomeAlert];
    const disk = {
      ...warning,
      id: "alert-disk",
      service: null,
      kind: "host" as const,
      name: "web-01",
      part: "/",
      rule: "disk-filling" as const,
      since: "2026-11-07T04:20:00Z",
    };
    vi.mocked(api.home).mockResolvedValue({ ...stormSnapshot, alerts: [critical, disk] });

    renderHome();

    const hours = await screen.findByRole("list", { name: "Hours" });
    expect(hours).not.toHaveTextContent("04:20");
    expect(hours).not.toHaveTextContent("busiest");
  });

  it("says so in the hero when no records arrived, instead of a dash", async () => {
    vi.mocked(api.home).mockResolvedValue({
      ...stormSnapshot,
      condition: { ...stormSnapshot.condition, errorRatio: null },
    });

    renderHome();

    expect(await screen.findByTestId("hero-ratio")).toHaveTextContent("No records");
  });

  it("opens the steps of another alert when it is chosen", async () => {
    vi.mocked(api.home).mockResolvedValue(stormSnapshot);
    const user = userEvent.setup();

    renderHome();
    const pane = await screen.findByRole("region", { name: "Needs you" });
    await user.click(within(pane).getByRole("button", { name: /billing-worker/ }));

    expect(within(pane).getByRole("button", { name: /billing-worker/ })).toHaveAttribute("aria-expanded", "true");
    expect(within(pane).getByRole("link", { name: "Open logs" })).toHaveAttribute(
      "href",
      "/explore/logs?q=service%3Abilling-worker+AND+level%3E%3Derror",
    );
  });

  it("shows clear skies and nothing to do when no alert is open", async () => {
    vi.mocked(api.home).mockResolvedValue(clearSnapshot);

    renderHome();

    expect(await screen.findByRole("heading", { level: 1, name: "Clear skies" })).toBeInTheDocument();
    expect(screen.getByText("Nothing needs you")).toBeVisible();
    expect(screen.getByRole("link", { name: "Alerts" })).toHaveAccessibleDescription("No open alerts");
  });

  it("keeps Needs you to the open alerts and leads to the alert history for the rest", async () => {
    vi.mocked(api.home).mockResolvedValue(stormSnapshot);

    renderHome();

    const pane = await screen.findByRole("region", { name: "Needs you" });
    expect(within(pane).queryByText("1 critical")).not.toBeInTheDocument();
    expect(within(pane).queryByText(/orders-api/)).not.toBeInTheDocument();
    expect(within(pane).queryByRole("list", { name: /services/ })).not.toBeInTheDocument();
    expect(within(pane).getByText("1 resolved since yesterday")).toBeVisible();
    expect(within(pane).getByRole("link", { name: "Alert history" })).toHaveAttribute("href", "/alerts");
  });

  it("lists every service and host in the estate, each host with its fullest or filling disk", async () => {
    vi.mocked(api.home).mockResolvedValue(stormSnapshot);

    renderHome();

    const estate = await screen.findByRole("region", { name: "Services and hosts" });
    expect(within(within(estate).getByRole("list", { name: "Services" })).getAllByRole("listitem")).toHaveLength(8);
    const hosts = within(estate).getByRole("list", { name: "Hosts" });
    expect(within(hosts).getByRole("link", { name: /web-01/ })).toHaveTextContent("/ full in 23 days");
    expect(within(hosts).getByRole("link", { name: /db-01/ })).toHaveTextContent("/data 58% full");
    expect(within(hosts).getAllByTestId("host-disk")).toHaveLength(2);
  });

  it("keeps the estate to nine services, the alerted first, and counts the rest", async () => {
    const [quiet] = stormSnapshot.blocks.filter((block) => block.health === "Ok") as [HomeBlock];
    const more = ["a-one", "a-two", "a-three", "a-four"].map((name) => ({
      ...quiet,
      id: `service:production/${name}`,
      name,
    }));
    const served = stormSnapshot.estate;
    // The server lists the services by name and again the worst first (VEY-68); the home takes the worst first.
    vi.mocked(api.home).mockResolvedValue({
      ...stormSnapshot,
      blocks: [...more, ...stormSnapshot.blocks],
      estate: {
        ...served,
        services: [...more, ...served.services],
        servicesWorstFirst: [...served.servicesWorstFirst.slice(0, 2), ...more, ...served.servicesWorstFirst.slice(2)],
      },
    });

    renderHome();

    const estate = await screen.findByRole("region", { name: "Services and hosts" });
    const tiles = within(within(estate).getByRole("list", { name: "Services" })).getAllByRole("link");
    expect(tiles).toHaveLength(9);
    expect(tiles.slice(0, 2).map((tile) => tile.textContent)).toEqual([
      expect.stringContaining("payments-gateway"),
      expect.stringContaining("billing-worker"),
    ]);
    expect(within(estate).getByRole("link", { name: "+3 more services" })).toHaveAttribute("href", "/explore/logs");
  });

  it("shows the latency and the filling disk from metrics", async () => {
    vi.mocked(api.home).mockResolvedValue(stormSnapshot);

    renderHome();

    const metrics = await screen.findByRole("region", { name: "Key metrics" });
    expect(within(metrics).getByText("380 ms")).toBeVisible();
    expect(within(metrics).getByText("slowest checkout-web 480 ms")).toBeVisible();
    // Four figures; disks are on their hosts in the estate and alerts in Needs you.
    expect(within(metrics).getAllByText(/^(Errors|Latency p95|Ingest|Log storage)$/)).toHaveLength(4);
    expect(within(metrics).queryByText("Fullest disk")).not.toBeInTheDocument();
    expect(within(metrics).queryByText("Alerts")).not.toBeInTheDocument();
    expect(within(metrics).getByText("of 19,920 records, 5 min")).toBeVisible();
    const outlook = screen.getByRole("region", { name: "Outlook" });
    expect(within(outlook).getByText("17 days")).toBeVisible();
    expect(within(outlook).getByText("23 days")).toBeVisible();
    expect(within(outlook).getByText("Disk / on web-01 is full at this pace (81% now)")).toBeVisible();
  });

  it("explains every tile behind its question mark", async () => {
    const user = userEvent.setup();
    vi.mocked(api.home).mockResolvedValue(stormSnapshot);

    renderHome();

    const metrics = await screen.findByRole("region", { name: "Key metrics" });
    expect(
      within(metrics)
        .getAllByRole("button", { name: /^What .* means$/ })
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(["What Errors means", "What Latency p95 means", "What Ingest means", "What Log storage means"]);
    for (const name of ["Observed", "Expected", "Services", "Hosts", "Outlook", "Needs you"]) {
      expect(screen.getByRole("button", { name: `What ${name} means` })).toBeInTheDocument();
    }
    // The question marks sit beside the headings, so the panels keep their names.
    expect(screen.getByRole("region", { name: "Needs you" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "What Ingest means" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/per second, averaged over the last 5 minutes/);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("says what it needs when there are no metrics", async () => {
    vi.mocked(api.home).mockResolvedValue({
      ...stormSnapshot,
      metrics: { ...stormSnapshot.metrics, latency: null },
      disks: [],
    });

    renderHome();

    expect(await screen.findByText("Not measured")).toBeVisible();
    expect(screen.getByText("Send HTTP server metrics")).toBeVisible();
    expect(screen.getByText("Disk outlooks come with host metrics", { exact: false })).toBeVisible();
  });

  it("says when no watched disk is filling", async () => {
    vi.mocked(api.home).mockResolvedValue(clearSnapshot);

    renderHome();

    expect(await screen.findByText("No disk fills up within 30 days on the watched host")).toBeVisible();
  });

  it("shows the coming hours with their expected load", async () => {
    vi.mocked(api.home).mockResolvedValue(stormSnapshot);

    renderHome();

    const strip = await screen.findByRole("list", { name: "Hours" });
    const hours = within(strip).getAllByRole("listitem");
    expect(hours).toHaveLength(13);
    expect(hours[6]).toHaveTextContent("Now5.8%");
    expect(hours[7]).toHaveTextContent("081.1×");
    expect(hours[12]).toHaveTextContent("13learning");
  });

  it("picks production when it exists and nothing was chosen", async () => {
    const all: HomeSnapshot = {
      ...clearSnapshot,
      environment: null,
      environments: [
        { name: "production", condition: "Clear", errorRatio: 0.001 },
        { name: "staging", condition: "Showers", errorRatio: 0.02 },
      ],
    };
    vi.mocked(api.home).mockImplementation((environment) =>
      Promise.resolve({ ...all, environment: environment ?? null }),
    );

    renderHome();

    await vi.waitFor(() => expect(api.home).toHaveBeenLastCalledWith("production", expect.anything()));
    expect(api.home).toHaveBeenCalledWith(null, expect.anything());
    expect(await screen.findByRole("button", { name: /^Environment: production/ })).toBeInTheDocument();
  });

  it("switches environment from the switcher and remembers the choice", async () => {
    const snapshot: HomeSnapshot = {
      ...clearSnapshot,
      environments: [
        { name: "production", condition: "Clear", errorRatio: 0.001 },
        { name: "staging", condition: "Showers", errorRatio: 0.02 },
      ],
    };
    vi.mocked(api.home).mockImplementation((environment) => Promise.resolve({ ...snapshot, environment }));
    vi.mocked(api.homeEnvironments).mockImplementation((search) =>
      Promise.resolve(environmentChoicesOf(snapshot.environments, search)),
    );
    const user = userEvent.setup();

    renderHome();
    await user.click(await screen.findByRole("button", { name: /^Environment:/ }));
    await user.click(
      await within(screen.getByRole("dialog", { name: "Choose an environment" })).findByRole("button", {
        name: /staging/,
      }),
    );

    await vi.waitFor(() => expect(api.home).toHaveBeenLastCalledWith("staging", expect.anything()));
    expect(localStorage.getItem("veyra.home.environment")).toBe(JSON.stringify({ environment: "staging" }));
  });

  it("refreshes every 15 seconds and keeps the last picture when a refresh fails", async () => {
    // Chosen before, so the screen does not switch environments by itself and only the timer fetches again.
    localStorage.setItem("veyra.home.environment", JSON.stringify({ environment: "production" }));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(api.home).mockResolvedValueOnce(stormSnapshot).mockRejectedValueOnce(new ApiError(503, "Unavailable"));

    renderHome();
    expect(await screen.findByRole("heading", { level: 1, name: "Storm over Services" })).toBeInTheDocument();
    const calls = vi.mocked(api.home).mock.calls.length;

    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });

    expect(vi.mocked(api.home).mock.calls.length).toBe(calls + 1);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not refresh: Unavailable");
    expect(screen.getByRole("heading", { level: 1, name: "Storm over Services" })).toBeInTheDocument();
  });

  it("says no records, without a percent sign, when no logs arrived", async () => {
    vi.mocked(api.home).mockResolvedValue({
      ...clearSnapshot,
      blocks: [],
      condition: { kind: "Clear", over: null, errorRatio: null },
      estate: { ...clearSnapshot.estate, services: [], servicesWorstFirst: [] },
    });

    renderHome();

    expect(await screen.findByTestId("hero-ratio")).toHaveTextContent("No recordsin the last 5 minutes");
    expect(screen.getByText("No logs arrived in the last hour.")).toBeVisible();
  });

  it("explains a failure before the first picture", async () => {
    vi.mocked(api.home).mockRejectedValue(new ApiError(500, "Storage is not configured."));

    renderHome();

    expect(await screen.findByRole("alert")).toHaveTextContent("Storage is not configured.");
  });

  it("lets an Admin set a log storage budget from the home when none is set", async () => {
    const unbudgeted = { ...stormSnapshot, storage: { ...(stormSnapshot.storage as HomeStorage), budgetBytes: null } };
    vi.mocked(api.home).mockResolvedValue(unbudgeted);
    vi.mocked(api.currentSession).mockResolvedValue({ ...viewer, role: "Admin" });

    renderHome();

    const metrics = await screen.findByRole("region", { name: "Key metrics" });
    expect(within(metrics).getByRole("link", { name: "Set a budget" })).toHaveAttribute(
      "href",
      "/settings?section=Data",
    );
  });

  it("HomeScreen_StorageLeftOut_SaysItIsLeftOutForThePersonsTeams", async () => {
    // Log storage covers the whole installation, so the server leaves it out for someone who sees part of it (ADR 0047).
    vi.mocked(api.home).mockResolvedValue({ ...stormSnapshot, storage: null });

    renderHome();

    const metrics = await screen.findByRole("region", { name: "Key metrics" });
    expect(within(metrics).getByText("left out for your teams")).toBeVisible();
    expect(within(metrics).queryByRole("link", { name: "Set a budget" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Outlook" })).toHaveTextContent(
      "Log storage is left out: your teams see part of Veyra",
    );
  });

  it("only says that no budget is set to people who cannot change it", async () => {
    const unbudgeted = { ...stormSnapshot, storage: { ...(stormSnapshot.storage as HomeStorage), budgetBytes: null } };
    vi.mocked(api.home).mockResolvedValue(unbudgeted);

    renderHome();

    const metrics = await screen.findByRole("region", { name: "Key metrics" });
    expect(within(metrics).getByText("no budget set")).toBeVisible();
    expect(within(metrics).queryByRole("link", { name: "Set a budget" })).not.toBeInTheDocument();
  });
});
