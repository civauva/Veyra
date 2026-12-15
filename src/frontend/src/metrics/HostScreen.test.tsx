import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { ChartLine, HostProgram } from "../api/types";
import { App } from "../app/App";
import { SessionProvider } from "../session/SessionProvider";
import { inSimple } from "../test/simpleView";
import { expectNoDeadMarks } from "../ui/instruments";
import { hostMetrics } from "./testMetrics";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      alertIgnores: vi.fn(),
      thingSummary: vi.fn(() => new Promise(() => undefined)),
      thingCounts: vi.fn(() =>
        Promise.resolve({ services: 0, databases: 0, hosts: 0, containers: 0, jobs: 0, checks: 0 }),
      ),
      thingStates: vi.fn(() => Promise.resolve([])),
      setupStatus: vi.fn(),
      currentSession: vi.fn(),
      signOut: vi.fn(),
      hostMetrics: vi.fn(),
      searchLogs: vi.fn(),
      summarizeLogs: vi.fn(() => new Promise(() => undefined)),
      alerts: vi.fn(),
      uptimeChecks: vi.fn(),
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

/** The address the router is at, for a test to read after a mark opens. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}${location.hash}`}</p>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SessionProvider>
        <App />
      </SessionProvider>
      <Where />
    </MemoryRouter>,
  );
}

const line = (label: string, value: number): ChartLine => ({
  label,
  points: [
    { at: "2026-11-10T10:00:00Z", value },
    { at: "2026-11-10T10:05:00Z", value },
  ],
  latest: value,
});

const program = (name: string, gigabytes: number): HostProgram => ({
  name,
  memoryBytes: gigabytes * 1024 ** 3,
  peakMemoryBytes: gigabytes * 1024 ** 3,
  memoryChangeBytes: name === "chrome.exe" ? 3.8 * 1024 ** 3 : 0.1 * 1024 ** 3,
  cpuRatio: 0.05,
  processes: name === "chrome.exe" ? 31 : 1,
  memory: line("memory", gigabytes * 1024 ** 3),
  cpu: line("cpu", 0.05),
});

const programs = {
  programs: [program("sqlservr.exe", 14), program("chrome.exe", 6), program("devenv.exe", 3)],
  othersCount: 118,
  othersMemoryBytes: 2.9 * 1024 ** 3,
};

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.alerts).mockResolvedValue({ items: [], next: null });
  vi.mocked(api.alertIgnores).mockResolvedValue([]);
  vi.mocked(api.currentSession).mockResolvedValue(viewer);
  vi.mocked(api.searchLogs).mockResolvedValue({ items: [], nextCursor: null });
  vi.mocked(api.hostMetrics).mockResolvedValue({ ...hostMetrics, programs });
});

describe("HostScreen", () => {
  it("HostScreen_SimpleNow_KeepsToTheRingsAndLeavesProgramsContainersAndLogsToAdvanced", async () => {
    vi.mocked(api.searchLogs).mockResolvedValue({
      items: [
        {
          id: 7,
          timestamp: "2026-11-10T06:58:00Z",
          observedTimestamp: "2026-11-10T06:58:01Z",
          severity: "Error",
          severityText: "ERROR",
          body: "The Veyra agent service terminated unexpectedly.",
          serviceName: "web-01",
          environment: "production",
          traceId: null,
          spanId: null,
          attributes: {},
          resourceAttributes: { "host.name": "web-01" },
        },
      ],
      nextCursor: null,
    });
    const { container } = renderAt("/hosts/web-01");

    await screen.findByRole("region", { name: "Now" });
    // The host's recent errors are its logs, which Simple leaves to Advanced (VEY-242).
    expect(await screen.findByRole("region", { name: "Recent errors" })).toHaveClass("advanced-only");
    const shown = inSimple(container);
    expect(shown.figures).toHaveLength(3);
    expect(shown.charts.length).toBeLessThanOrEqual(1);

    const strip = screen.getByRole("navigation", { name: "Areas" });
    const item = (name: string) =>
      within(strip)
        .getByRole("link", { name: new RegExp(`^${name}`) })
        .closest("li");
    expect(item("Programs")).toHaveClass("advanced-only");
    expect(item("Containers")).toHaveClass("advanced-only");
    expect(item("Resources")).not.toHaveClass("advanced-only");
    expect(item("Checks")).not.toHaveClass("advanced-only");
  });

  it("HostScreen_NowRings_OpenTheAreasTheySumUp", async () => {
    renderAt("/hosts/web-01?range=7d");

    const now = await screen.findByRole("region", { name: "Now" });
    expect(within(now).getByRole("link", { name: /^CPU 4\d%/ })).toHaveAttribute(
      "href",
      "/hosts/web-01/resources?range=7d",
    );
    expect(within(now).getByRole("link", { name: /^Disk \/ 81%/ })).toHaveAttribute(
      "href",
      "/hosts/web-01/resources?range=7d#host-disks",
    );
  });

  it("HostScreen_SimpleResources_AsksForTheShortReadAndLeadsEveryMark", async () => {
    renderAt("/hosts/web-01/resources");

    const chart = await screen.findByRole("application", { name: /CPU and memory/ });
    expect(api.hostMetrics).toHaveBeenLastCalledWith("web-01", "24h", expect.any(AbortSignal), true);

    expectNoDeadMarks(document.body);

    // A moment of CPU and memory opens the programs that ran then.
    fireEvent.focus(chart);
    expect(screen.getByRole("status")).toHaveTextContent("Click to see the programs then · Enter opens");
    fireEvent.keyDown(chart, { key: "Enter" });
    expect(screen.getByTestId("address")).toHaveTextContent(/^\/hosts\/web-01\/programs\?from=.+&to=.+$/);
  });

  it("HostScreen_Disks_AreRankedBarsLeadingToTheirRule", async () => {
    renderAt("/hosts/web-01/resources");

    const disks = await screen.findByRole("region", { name: "Disks" });
    const root = within(disks).getByRole("link", { name: /^\/: 81%/ });
    expect(root).toHaveAttribute("href", "/alerts/rules/disk-filling?kind=host&name=web-01&part=%2F");
    expect(within(disks).getByRole("link", { name: /^\/var\/log: 34%/ })).toHaveAttribute(
      "href",
      "/alerts/rules/disk-space?kind=host&name=web-01&part=%2Fvar%2Flog",
    );
    expectNoDeadMarks(disks);
  });

  it("HostScreen_AdvancedResources_NetworkMomentsOpenTheHostsLogsThen", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderAt("/hosts/web-01/resources");

    const chart = await screen.findByRole("application", { name: /^Network/ });
    expect(api.hostMetrics).toHaveBeenLastCalledWith("web-01", "24h", expect.any(AbortSignal), false);

    fireEvent.focus(chart);
    expect(within(chart).getByRole("status")).toHaveTextContent("Click to read the host's logs then · Enter opens");
    fireEvent.keyDown(chart, { key: "Enter" });
    // Explore is read in when first opened, so the address moves once it is there.
    await waitFor(() =>
      expect(screen.getByTestId("address")).toHaveTextContent(/^\/explore\/logs\?q=host%3Aweb-01&from=.+&to=.+$/),
    );
  });

  it("HostScreen_Programs_OpenTheirOwnLinesFromTheBarAndTheLegend", async () => {
    const user = userEvent.setup();
    localStorage.setItem("veyra.view", "advanced");
    renderAt("/hosts/web-01/programs?range=6h");

    const panel = await screen.findByRole("region", { name: "Programs by memory" });
    const chrome = within(panel).getByRole("link", { name: /^chrome\.exe \(31\): 6 GB/ });
    expect(chrome).toHaveAttribute("href", "/hosts/web-01/programs?range=6h&program=chrome.exe");
    expect(panel).toHaveTextContent("Everything else (118 programs)");

    const legend = within(panel).getByRole("link", { name: /^devenv\.exe 3 GB/ });
    expect(legend).toHaveAttribute("href", "/hosts/web-01/programs?range=6h&program=devenv.exe");

    await user.click(chrome);
    expect(await screen.findByRole("img", { name: /^chrome\.exe: memory/ })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /^chrome\.exe: CPU/ })).toBeInTheDocument();
    expect(screen.getByTestId("address")).toHaveTextContent("program=chrome.exe");
    expectNoDeadMarks(document.body);
  });

  it("HostScreen_Containers_RowsOpenTheContainerAndCarryTheirAlertsAndLogs", async () => {
    renderAt("/hosts/web-01/containers?range=6h");

    const panel = await screen.findByRole("region", { name: "Containers" });
    const worker = within(panel).getByRole("link", { name: /^shop-worker/ });
    expect(worker).toHaveAttribute("data-mark", "row");
    expect(worker).toHaveAttribute("href", "/containers/web-01/shop-worker?range=6h");
    expect(within(panel).getByRole("img", { name: /^CPU of shop-worker: latest/ })).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: "Logs of shop-worker" })).toHaveAttribute(
      "href",
      "/explore/logs?q=service%3Ashop-worker",
    );
    expectNoDeadMarks(document.body);
  });

  it("ContainerScreen_CpuMoments_OpenTheContainersLogsThen", async () => {
    renderAt("/containers/web-01/shop-worker");

    const chart = await screen.findByRole("application", { name: /^CPU of shop-worker/ });
    // The container reads its host as the host's page does, so going between them reads once.
    expect(api.hostMetrics).toHaveBeenLastCalledWith("web-01", "24h", expect.any(AbortSignal), true);
    expectNoDeadMarks(document.body);

    fireEvent.focus(chart);
    expect(within(chart).getByRole("status")).toHaveTextContent("Click to read its logs then · Enter opens");
    fireEvent.keyDown(chart, { key: "Enter" });
    await waitFor(() =>
      expect(screen.getByTestId("address")).toHaveTextContent(
        /^\/explore\/logs\?q=service%3Ashop-worker&from=.+&to=.+$/,
      ),
    );
  });
});
