import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type {
  DatabaseServerRow,
  DatabasesHeader,
  HostRow,
  HostsHeader,
  ResourcePage,
  ServiceRow,
  ServicesHeader,
} from "../api/types";
import { DatabasesScreen } from "./DatabasesScreen";
import { HostsScreen } from "./HostsScreen";
import { ServicesScreen } from "./ServicesScreen";
import { inSimple } from "../test/simpleView";
import { SignedIn } from "../test/signedIn";
import { fromMenu } from "../ui/wayBack";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: { resourceServices: vi.fn(), resourceHosts: vi.fn(), resourceDatabases: vi.fn(), thingCounts: vi.fn() },
  };
});

/** What Simple asks the server for: what needs you. */
const needsYou = "critical,warning,silent";

function service(name: string, health: ServiceRow["health"], silent = false): ServiceRow {
  return {
    name,
    environment: "production",
    health,
    silent,
    requestsPerMinute: 680,
    p95Seconds: 0.108,
    errorRatio: 0.084,
    instances: 3,
    hosts: ["docker-02"],
    lastSeenAt: "2026-11-26T08:59:00Z",
    requests: [1, 3, 2, 5],
  };
}

const servicesHeader: ServicesHeader = {
  total: 12,
  healthy: 10,
  critical: 1,
  warning: 1,
  silent: 1,
  requests: 1_240_000,
  requestsChange: 0.12,
  errorRatio: 0.0038,
  errorRatioChange: 0.0012,
  p95Seconds: 0.214,
  p95Change: 0,
  instances: 28,
  hosts: 9,
};

/** The hosts' figures, for every host the filters keep. */
const hostsHeader: HostsHeader = {
  known: 1,
  online: 1,
  containers: 0,
  cpuAverage: 0.31,
  cpuBusiest: null,
  memoryAverage: 0.58,
  memoryFullest: null,
  disksFilling: 0,
  disksFillingFirst: null,
};

/** The database servers' figures, for every server the filters keep. */
const databasesHeader: DatabasesHeader = {
  servers: 0,
  silent: 0,
  databases: 0,
  dataBytes: null,
  growthBytes: null,
  lateBackups: 0,
  lateBackupFirst: null,
  blockingChains: 0,
  blockingServer: null,
};

function servicesPage(items: ServiceRow[], next: string | null = null): ResourcePage<ServicesHeader, ServiceRow> {
  return { header: servicesHeader, items, total: 12, next };
}

function renderAt(path: string, element: ReactNode) {
  return render(<MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>);
}

beforeEach(() => {
  localStorage.setItem("veyra.view", "advanced");
  vi.mocked(api.resourceServices).mockResolvedValue(servicesPage([service("CustomerSync", "Critical")], "page-2"));
  vi.mocked(api.thingCounts).mockResolvedValue({
    services: 12,
    databases: 6,
    hosts: 9,
    containers: 3,
    jobs: 7,
    checks: null,
  });
});

afterEach(() => {
  localStorage.clear();
});

describe("Simple lists what needs you (VEY-242)", () => {
  beforeEach(() => {
    localStorage.setItem("veyra.view", "simple");
  });

  it("ServicesScreen_Simple_AsksForWhatNeedsYouAndSaysHowManyMoreAreFine", async () => {
    vi.mocked(api.resourceServices).mockResolvedValue({
      ...servicesPage([service("CustomerSync", "Critical"), service("Import.Worker", "Ok", true)]),
      total: 2,
    });
    const { container } = renderAt("/services", <ServicesScreen />);

    expect(await screen.findByText(/^10 more are fine/, { selector: "p" })).toBeVisible();
    expect(vi.mocked(api.resourceServices).mock.calls[0]?.[0].filters).toEqual({ health: needsYou });
    expect(inSimple(container).figures.length).toBeLessThanOrEqual(4);
    expect(screen.queryByRole("combobox", { name: /Health/ })).not.toBeInTheDocument();
  });

  it("ServicesScreen_ShowThemAll_SwitchesToAdvancedAndAsksForEvery", async () => {
    vi.mocked(api.resourceServices).mockResolvedValue({
      ...servicesPage([service("CustomerSync", "Critical")]),
      total: 1,
    });
    renderAt("/services", <ServicesScreen />);

    await userEvent.click(await screen.findByRole("button", { name: "Show them all" }));

    await waitFor(() => expect(vi.mocked(api.resourceServices).mock.calls.at(-1)?.[0].filters).toEqual({}));
    expect(localStorage.getItem("veyra.view")).toBe("advanced");
  });

  it("ServicesScreen_SimpleWithAHealthInTheAddress_AsksForIt", async () => {
    renderAt("/services?health=silent", <ServicesScreen />);

    await screen.findByText("CustomerSync");

    expect(vi.mocked(api.resourceServices).mock.calls[0]?.[0].filters).toEqual({ health: "silent" });
    expect(screen.queryByText(/more are fine/)).not.toBeInTheDocument();
  });

  it("HostsScreen_SimpleHosts_AsksForTheHostsThatNeedYou", async () => {
    vi.mocked(api.resourceHosts).mockResolvedValue({ header: hostsHeader, items: [], total: 1, next: null });
    const { container } = renderAt("/hosts", <HostsScreen kind="host" />);

    expect(await screen.findByText(/^8 more are fine/, { selector: "p" })).toBeVisible();
    expect(vi.mocked(api.resourceHosts).mock.calls[0]?.[0].filters).toEqual({ health: needsYou, kind: "host" });
    expect(inSimple(container).figures.length).toBeLessThanOrEqual(4);
  });

  it("DatabasesScreen_Simple_AsksForTheServersThatNeedYou", async () => {
    vi.mocked(api.resourceDatabases).mockResolvedValue({ header: databasesHeader, items: [], total: 0, next: null });
    const { container } = renderAt("/databases", <DatabasesScreen />);

    expect(await screen.findByText(/^6 more are fine/, { selector: "p" })).toBeVisible();
    expect(vi.mocked(api.resourceDatabases).mock.calls[0]?.[0].filters).toEqual({ health: needsYou });
    expect(inSimple(container).figures.length).toBeLessThanOrEqual(4);
  });

  it("DatabasesScreen_Advanced_AsksForEveryServer", async () => {
    localStorage.setItem("veyra.view", "advanced");
    vi.mocked(api.resourceDatabases).mockResolvedValue({ header: databasesHeader, items: [], total: 0, next: null });
    renderAt("/databases", <DatabasesScreen />);

    expect(await screen.findByText("every database backed up in time")).toBeInTheDocument();
    expect(vi.mocked(api.resourceDatabases).mock.calls[0]?.[0].filters).toEqual({});
    expect(screen.queryByText(/more are fine/)).not.toBeInTheDocument();
  });
});

describe("Services", () => {
  it("ServicesScreen_Header_ShowsTheServersFiguresAndChanges", async () => {
    renderAt("/services", <ServicesScreen />);

    const figures = await screen.findByRole("region", { name: "Figures" });
    expect(await within(figures).findByText("1.24M")).toBeVisible();
    expect(within(figures).getByText("↑ 12% vs the period before")).toBeVisible();
    expect(within(figures).getByText("↑ 0.12 pp vs the period before")).toBeVisible();
    expect(screen.getByText("1 critical · 1 warning")).toBeVisible();
  });

  it("ServicesScreen_Rows_KeepTheServersOrderAndLeadToTheService", async () => {
    vi.mocked(api.resourceServices).mockResolvedValue(
      servicesPage([service("CustomerSync", "Critical"), service("Import.Worker", "Ok", true)]),
    );
    renderAt("/services", <ServicesScreen />);

    expect(await screen.findByText("Import.Worker")).toBeVisible();
    const rows = screen.getAllByRole("row");
    expect(rows[1]).toHaveTextContent("CustomerSync");
    expect(rows[2]).toHaveTextContent("Silent");
    expect(screen.getByRole("link", { name: "CustomerSync" })).toHaveAttribute("href", "/services/CustomerSync");
  });

  it("ServicesScreen_RequestsLine_OpensTheServiceKeepingTheRange", async () => {
    renderAt("/services?range=6h", <ServicesScreen />);

    const line = await screen.findByRole("link", { name: /^Requests of CustomerSync: latest 5\/min/ });
    expect(line).toHaveAttribute("data-mark", "spark");
    expect(line).toHaveAttribute("href", "/services/CustomerSync?range=6h");
    expect(screen.getByRole("link", { name: "CustomerSync" })).toHaveAttribute(
      "href",
      "/services/CustomerSync?range=6h",
    );
  });

  it("ServicesScreen_Filter_AsksTheServerWithIt", async () => {
    renderAt("/services", <ServicesScreen />);
    await screen.findByText("CustomerSync");

    await userEvent.selectOptions(screen.getByRole("combobox", { name: /Health/ }), "warning");

    await waitFor(() =>
      expect(vi.mocked(api.resourceServices).mock.calls.at(-1)?.[0].filters).toEqual({ health: "warning" }),
    );
  });

  it("ServicesScreen_Filters_SitInTheListCardUnderItsTitle", async () => {
    renderAt("/services", <ServicesScreen />);
    await screen.findByText("CustomerSync");

    const list = document.querySelector("[data-assistant-part='list']") as HTMLElement;
    expect(within(list).getByRole("combobox", { name: /Health/ })).toBeVisible();
    expect(within(list).getByRole("searchbox")).toBeVisible();
  });

  it("ServicesScreen_LoadMore_AddsTheNextPage", async () => {
    vi.mocked(api.resourceServices).mockImplementation((query) =>
      Promise.resolve(
        query.cursor === "page-2"
          ? servicesPage([service("Orders.API", "Ok")])
          : servicesPage([service("CustomerSync", "Critical")], "page-2"),
      ),
    );
    renderAt("/services", <ServicesScreen />);

    await userEvent.click(await screen.findByRole("button", { name: "Load more" }));

    expect(await screen.findByText("Orders.API")).toBeVisible();
    expect(screen.getByText("CustomerSync")).toBeVisible();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument());
  });
});

describe("The only item (VEY-202)", () => {
  /** Where the router is. */
  function Address() {
    const location = useLocation();

    return <output data-testid="address">{`${location.pathname}${location.search}`}</output>;
  }

  /**
   * The services list opened from the menu by a person who chose to open the only item, or not.
   *
   * @param chosen - Whether they chose it.
   */
  function openFromMenu(chosen: boolean) {
    return render(
      <SignedIn
        session={{
          id: "1",
          email: "ana@example.com",
          displayName: "Ana",
          role: "Viewer",
          timeZone: null,
          look: { chosen: null, default: "console", mayChoose: true },
          openOnlyItem: chosen,
        }}
      >
        <MemoryRouter initialEntries={[{ pathname: "/services", search: "?range=6h", state: fromMenu }]}>
          <Routes>
            <Route path="/services" element={<ServicesScreen />} />
            <Route path="*" element={<Address />} />
          </Routes>
        </MemoryRouter>
      </SignedIn>,
    );
  }

  it("ServicesScreen_OneServiceFromTheMenu_OpensItKeepingTheRange", async () => {
    vi.mocked(api.resourceServices).mockResolvedValue({ ...servicesPage([service("CustomerSync", "Ok")]), total: 1 });
    openFromMenu(true);

    expect(await screen.findByTestId("address")).toHaveTextContent("/services/CustomerSync?range=6h");
  });

  it("ServicesScreen_OneServiceNotChosen_ListsIt", async () => {
    vi.mocked(api.resourceServices).mockResolvedValue({ ...servicesPage([service("CustomerSync", "Ok")]), total: 1 });
    openFromMenu(false);

    expect(await screen.findByRole("link", { name: "CustomerSync" })).toBeVisible();
    expect(screen.queryByTestId("address")).not.toBeInTheDocument();
  });

  it("ServicesScreen_TwoServices_ListsThem", async () => {
    vi.mocked(api.resourceServices).mockResolvedValue({
      ...servicesPage([service("CustomerSync", "Ok"), service("Import.Worker", "Ok")]),
      total: 2,
    });
    openFromMenu(true);

    expect(await screen.findByRole("link", { name: "Import.Worker" })).toBeVisible();
    expect(screen.queryByTestId("address")).not.toBeInTheDocument();
  });
});

describe("Hosts and databases", () => {
  it("HostsScreen_SilentHost_StaysListedWithTheDiskThatFillsFirst", async () => {
    const host = (name: string, silent: boolean): HostRow => ({
      name,
      kind: "host",
      os: "Linux",
      parent: null,
      health: "Ok",
      silent,
      cpuRatio: silent ? null : 0.18,
      memoryRatio: 0.43,
      fullestDiskRatio: 0.89,
      runs: ["Orders.API"],
      runsCount: 1,
      lastSeenAt: "2026-11-26T08:54:00Z",
    });
    vi.mocked(api.resourceHosts).mockResolvedValue({
      header: {
        known: 12,
        online: 11,
        containers: 6,
        cpuAverage: 0.31,
        cpuBusiest: { name: "payments-5c2", ratio: 0.71 },
        memoryAverage: 0.58,
        memoryFullest: null,
        disksFilling: 1,
        disksFillingFirst: { host: "sql-01", mount: "D:", hoursLeft: 38 },
      },
      items: [host("branch-01", true), host("web-01", false)],
      total: 2,
      next: null,
    });
    renderAt("/hosts", <HostsScreen />);

    expect(await screen.findByText("branch-01")).toBeVisible();
    expect(screen.getByText("Silent", { selector: ".rs-pill" })).toBeVisible();
    expect(screen.getByText("sql-01 D: full in ~38 h")).toBeVisible();
    expect(screen.getByText("1 silent · 1 disk filling")).toBeVisible();
  });

  it("DatabasesScreen_LateBackup_IsNamedAndRed", async () => {
    const server: DatabaseServerRow = {
      engine: "microsoft.sql_server",
      server: "SQL-PROD-01",
      version: "SQL Server 2022 CU14",
      health: "Warning",
      silent: false,
      databases: 13,
      sizeBytes: 382_000_000_000,
      growthBytesPerDay: 1_800_000_000,
      lastFullBackupAgeSeconds: 21_600,
      lateBackups: 1,
      blockingChains: 3,
      cpuRatio: 0.28,
    };
    vi.mocked(api.resourceDatabases).mockResolvedValue({
      header: {
        servers: 6,
        silent: 1,
        databases: 35,
        dataBytes: 2_100_000_000_000,
        growthBytes: 14_000_000_000,
        lateBackups: 1,
        lateBackupFirst: { server: "SQL-PROD-01", database: "Reporting" },
        blockingChains: 3,
        blockingServer: "SQL-PROD-01",
      },
      items: [server],
      total: 1,
      next: null,
    });
    renderAt("/databases", <DatabasesScreen />);

    expect(await screen.findByText("Reporting on SQL-PROD-01")).toBeVisible();
    expect(screen.getByRole("link", { name: "SQL-PROD-01" })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/SQL-PROD-01",
    );
    expect(screen.getByText(/1 late/)).toHaveClass("rs-bad");
  });
});
