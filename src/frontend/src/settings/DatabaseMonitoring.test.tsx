import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { Agent, PostgresServer, SqlServer } from "../api/types";
import type { ReactElement } from "react";

import { App } from "../app/App";
import { SessionProvider } from "../session/SessionProvider";
import { inSimple } from "../test/simpleView";
import { AgentsPanel } from "./AgentsPanel";
import { DatabaseMonitoring } from "./DatabaseMonitoring";
import { sessionWith, settingsViewerAccess } from "../users/testAccess";
import { listingOf, settingsPage } from "./testSettings";
import { clearSnapshot } from "../home/testSnapshots";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      setupStatus: vi.fn(),
      currentSession: vi.fn(),
      signOut: vi.fn(),
      home: vi.fn(),
      settings: vi.fn(),
      settingsListing: vi.fn(),
      sqlServers: vi.fn(),
      agents: vi.fn(),
      agentsSummary: vi.fn(),
      createSqlServer: vi.fn(),
      updateSqlServer: vi.fn(),
      deleteSqlServer: vi.fn(),
      postgresServers: vi.fn(),
      createPostgresServer: vi.fn(),
      updatePostgresServer: vi.fn(),
      deletePostgresServer: vi.fn(),
      addAgent: vi.fn(),
      newAgentCode: vi.fn(),
      deleteAgent: vi.fn(),
    },
  };
});

const admin = {
  id: "1",
  email: "ana@example.com",
  displayName: "Ana Admin",
  role: "Admin" as const,
  timeZone: null,
  look: { chosen: null, default: "forecast", mayChoose: true },
};

const builtIn: Agent = {
  id: "a1",
  name: "Built in",
  placement: "BuiltIn",
  state: "Online",
  version: "0.140.1",
  hostName: "veyra-agent",
  operatingSystem: "Alpine 3.22.2",
  lastSeenAt: new Date().toISOString(),
  error: null,
  servers: 2,
  createdAt: "2026-11-13T08:00:00Z",
  installed: true,
  codeExpiresAt: null,
  host: false,
  eventLog: false,
  iis: false,
  docker: false,
  hostEnvironment: "production",
  expectedVersion: "0.140.1",
  versionState: "Current",
  cpuCores: null,
  memoryBytes: null,
};

const receiving: SqlServer = {
  id: "s1",
  name: "sql-prod-01",
  address: "sql-prod-01.corp.local",
  port: 1433,
  environment: "production",
  agentId: "a1",
  agentName: "Built in",
  login: "veyra_monitor",
  encryption: "Required",
  state: "Receiving",
  detail: null,
  since: new Date().toISOString(),
  createdAt: "2026-11-13T08:00:00Z",
  changedAt: "2026-11-13T08:00:00Z",
  platform: "SqlServer",
  database: null,
};

const refused: SqlServer = {
  ...receiving,
  id: "s2",
  name: "sql-report-02",
  address: "sql-report-02.corp.local",
  state: "LoginFailed",
  detail: "Login failed for user 'veyra_monitor'.",
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SessionProvider>
        <App />
      </SessionProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  // The shell settles its environment from the home snapshot before a screen reads (VEY-171), as a server answers it.
  vi.mocked(api.home).mockResolvedValue(clearSnapshot);
  localStorage.clear();
  vi.mocked(api.currentSession).mockResolvedValue(admin);
  vi.mocked(api.settings).mockResolvedValue(settingsPage);
  vi.mocked(api.settingsListing).mockImplementation((choices) => Promise.resolve(listingOf(settingsPage, choices)));
  vi.mocked(api.sqlServers).mockResolvedValue([receiving, refused]);
  vi.mocked(api.postgresServers).mockResolvedValue([]);
  vi.mocked(api.agents).mockResolvedValue([builtIn]);
  // The server counts the servers and agents for the section list (VEY-68).
  vi.mocked(api.agentsSummary).mockResolvedValue({
    sqlServers: 2,
    postgresServers: 0,
    needLook: 1,
    agents: 1,
    agentsOnline: 1,
  });
});

describe("PostgreSQL on Database monitoring", () => {
  const pgMain: PostgresServer = {
    id: "p1",
    name: "pg-main",
    address: "pg-main.corp.local",
    port: 5432,
    environment: "production",
    agentId: "a1",
    agentName: "Built in",
    login: "veyra_monitor",
    encryption: "Required",
    state: "Receiving",
    detail: null,
    since: new Date().toISOString(),
    createdAt: "2026-11-16T08:00:00Z",
    changedAt: "2026-11-16T08:00:00Z",
  };

  it("shows each PostgreSQL server with its state and its database screen", async () => {
    vi.mocked(api.postgresServers).mockResolvedValue([
      pgMain,
      { ...pgMain, id: "p2", name: "pg-replica", state: "LoginFailed" },
    ]);
    renderAt("/settings?section=Databases");

    const main = await screen.findByRole("article", { name: "pg-main" });
    expect(within(main).getByText("Receiving")).toBeVisible();
    expect(within(main).getByText(/PostgreSQL · pg-main.corp.local:5432/)).toBeVisible();
    expect(within(main).getByRole("link", { name: "Open" })).toHaveAttribute("href", "/databases/postgresql/pg-main");

    const replica = screen.getByRole("article", { name: "pg-replica" });
    expect(within(replica).getByText(/pg_hba.conf does not let the agent in/)).toBeVisible();
  });

  it("counts PostgreSQL servers beside SQL Servers in the section list", async () => {
    vi.mocked(api.postgresServers).mockResolvedValue([pgMain]);
    vi.mocked(api.agentsSummary).mockResolvedValue({
      sqlServers: 2,
      postgresServers: 1,
      needLook: 1,
      agents: 1,
      agentsOnline: 1,
    });
    renderAt("/settings?section=Databases");

    const sections = await screen.findByRole("navigation", { name: "Settings sections" });

    await waitFor(() =>
      expect(within(sections).getByRole("link", { name: /Database monitoring/ })).toHaveTextContent(
        "2 SQL Servers · 1 PostgreSQL · 1 needs a look",
      ),
    );
  });

  it("adds a server with the role script to copy, then follows the check", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createPostgresServer).mockResolvedValue({
      ...pgMain,
      id: "p3",
      name: "pg-branch",
      state: "WaitingForData",
      since: null,
      changedAt: new Date().toISOString(),
    });
    renderAt("/settings?section=Databases");

    await user.click(await screen.findByRole("button", { name: "+ Add PostgreSQL" }));
    const panel = screen.getByRole("dialog", { name: "Add a PostgreSQL server" });
    expect(within(panel).getByRole("textbox", { name: "Port" })).toHaveValue("5432");
    await user.type(within(panel).getByRole("textbox", { name: /Name in Veyra/ }), "pg-branch");
    await user.type(within(panel).getByRole("textbox", { name: "Address" }), "10.20.0.15");
    await user.click(within(panel).getByRole("radio", { name: "Trust its certificate" }));

    const script = within(panel).getByLabelText("Role script");
    expect(script).toHaveTextContent('CREATE ROLE "veyra_monitor" LOGIN PASSWORD');
    expect(script).toHaveTextContent('GRANT pg_monitor TO "veyra_monitor";');
    expect(script).toHaveTextContent("••••••••••••");
    await user.click(within(panel).getByRole("button", { name: "Copy" }));
    const copied = await navigator.clipboard.readText();

    await user.click(within(panel).getByRole("button", { name: "Save and start watching" }));

    const input = vi.mocked(api.createPostgresServer).mock.calls[0]?.[0];
    expect(input).toMatchObject({
      name: "pg-branch",
      address: "10.20.0.15",
      port: 5432,
      environment: "production",
      agentId: "a1",
      login: "veyra_monitor",
      encryption: "TrustServerCertificate",
    });
    expect(input?.password).toMatch(/^[A-Za-z0-9]{24}$/);
    expect(copied).toContain(`PASSWORD '${input?.password}'`);
    expect(await within(panel).findByRole("status")).toHaveTextContent("Waiting for first data");
  });

  it("changes a server without sending a password unless a new one is made", async () => {
    const user = userEvent.setup();
    vi.mocked(api.postgresServers).mockResolvedValue([pgMain]);
    vi.mocked(api.updatePostgresServer).mockResolvedValue(pgMain);
    renderAt("/settings?section=Databases");

    await user.click(
      within(await screen.findByRole("article", { name: "pg-main" })).getByRole("button", { name: "Edit" }),
    );
    const panel = screen.getByRole("dialog", { name: "Change pg-main" });
    expect(within(panel).getByRole("textbox", { name: /Name in Veyra/ })).toHaveAttribute("readonly");
    // The stored password is never shown back, so the grants alone bring the role up to date (VEY-129).
    expect(within(panel).getByLabelText("Grants script")).toHaveTextContent('GRANT pg_monitor TO "veyra_monitor";');
    expect(within(panel).getByLabelText("Grants script")).not.toHaveTextContent("PASSWORD");
    await user.click(within(panel).getByRole("button", { name: "Give the role a new password" }));
    expect(within(panel).getByLabelText("Role script")).toHaveTextContent('ALTER ROLE "veyra_monitor" LOGIN PASSWORD');
    expect(within(panel).getByLabelText("Role script")).toHaveTextContent('CREATE ROLE "veyra_monitor" LOGIN PASSWORD');
    await user.click(within(panel).getByRole("button", { name: "Save changes" }));

    expect(vi.mocked(api.updatePostgresServer).mock.calls[0]?.[0]).toBe("p1");
    expect(vi.mocked(api.updatePostgresServer).mock.calls[0]?.[1].password).toMatch(/^[A-Za-z0-9]{24}$/);
  });

  it("removes a server after a second click", async () => {
    const user = userEvent.setup();
    vi.mocked(api.postgresServers).mockResolvedValue([pgMain]);
    vi.mocked(api.deletePostgresServer).mockResolvedValue(undefined);
    renderAt("/settings?section=Databases");

    const card = await screen.findByRole("article", { name: "pg-main" });
    await user.click(within(card).getByRole("button", { name: "Remove" }));
    await user.click(within(card).getByRole("button", { name: "Remove pg-main" }));

    expect(api.deletePostgresServer).toHaveBeenCalledWith("p1");
    expect(api.deleteSqlServer).not.toHaveBeenCalled();
  });
});

describe("Database monitoring", () => {
  it("shows each server with its state in words and what to do", async () => {
    renderAt("/settings?section=Databases");

    const prod = await screen.findByRole("article", { name: "sql-prod-01" });
    expect(within(prod).getByText("Receiving")).toBeVisible();
    expect(within(prod).getByText(/read by the built-in agent/)).toBeVisible();
    expect(within(prod).getByRole("link", { name: "Open" })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-prod-01",
    );

    const report = screen.getByRole("article", { name: "sql-report-02" });
    expect(within(report).getByText("Login failed")).toBeVisible();
    expect(within(report).getByText(/SQL Server refused the login veyra_monitor/)).toBeVisible();
    expect(within(report).getByRole("button", { name: "Fix" })).toBeVisible();
  });

  it("explains the agent, the server cards, and their alerts with a question mark", async () => {
    const user = userEvent.setup();
    renderAt("/settings?section=Databases");

    await screen.findByRole("article", { name: "sql-prod-01" });
    const strip = screen.getByRole("status", { name: "Agent" });
    expect(within(strip).getByRole("button", { name: "What Agent means" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "What Database servers means" })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "What Alerts for these servers means" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/Deadlocks/);
  });

  it("counts the servers that need a look in the section list", async () => {
    renderAt("/settings?section=Databases");

    const sections = await screen.findByRole("navigation", { name: "Settings sections" });

    await waitFor(() =>
      expect(within(sections).getByRole("link", { name: /Database monitoring/ })).toHaveTextContent(
        "2 SQL Servers · 1 needs a look",
      ),
    );
    expect(within(sections).getByRole("link", { name: /Agents/ })).toHaveTextContent("1 of 1 online");
  });

  it("adds a server with a password made here, the login script to copy, and then follows the check", async () => {
    const user = userEvent.setup();
    const added: SqlServer = {
      ...receiving,
      id: "s3",
      name: "sql-branch-03",
      address: "10.20.0.14",
      state: "WaitingForData",
      since: null,
      changedAt: new Date().toISOString(),
    };
    vi.mocked(api.createSqlServer).mockResolvedValue(added);
    renderAt("/settings?section=Databases");

    await user.click(await screen.findByRole("button", { name: "+ Add SQL Server" }));
    const panel = screen.getByRole("dialog", { name: "Add a SQL Server" });
    await user.type(within(panel).getByRole("textbox", { name: /Name in Veyra/ }), "sql-branch-03");
    await user.type(within(panel).getByRole("textbox", { name: "Address" }), "10.20.0.14");
    await user.click(within(panel).getByRole("radio", { name: "Trust its certificate" }));

    // The script shows the password hidden, and copies it in full.
    expect(within(panel).getByLabelText("Login script")).toHaveTextContent("CREATE LOGIN [veyra_monitor]");
    expect(within(panel).getByLabelText("Login script")).toHaveTextContent("••••••••••••");
    await user.click(within(panel).getByRole("button", { name: "Copy" }));
    // user-event puts its own clipboard in place, which reads back what was written.
    const copied = await navigator.clipboard.readText();
    expect(copied).toMatch(/WITH PASSWORD = N'[A-Za-z0-9]{24}';/);

    await user.click(within(panel).getByRole("button", { name: "Save and start watching" }));

    const input = vi.mocked(api.createSqlServer).mock.calls[0]?.[0];
    expect(input).toMatchObject({
      name: "sql-branch-03",
      address: "10.20.0.14",
      port: 1433,
      environment: "production",
      agentId: "a1",
      login: "veyra_monitor",
      encryption: "TrustServerCertificate",
    });
    expect(copied).toContain(`N'${input?.password}'`);
    expect(await within(panel).findByRole("status")).toHaveTextContent("Waiting for first data");
    expect(within(panel).getByText(/Logged in as veyra_monitor/)).toHaveTextContent("not known yet");
  });

  it("asks for the database of an Azure SQL Database and shows the script for that database", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createSqlServer).mockResolvedValue({ ...receiving, id: "s5", platform: "AzureSqlDatabase" });
    renderAt("/settings?section=Databases");

    await user.click(await screen.findByRole("button", { name: "+ Add SQL Server" }));
    const panel = screen.getByRole("dialog", { name: "Add a SQL Server" });
    expect(within(panel).queryByRole("textbox", { name: /Database/ })).toBeNull();

    await user.click(within(panel).getByRole("radio", { name: "Azure SQL Database" }));
    await user.type(within(panel).getByRole("textbox", { name: /Name in Veyra/ }), "azure-orders");
    await user.type(within(panel).getByRole("textbox", { name: "Address" }), "orders.database.windows.net");
    await user.type(within(panel).getByRole("textbox", { name: /Database/ }), "orders");

    const script = within(panel).getByLabelText("Login script");
    expect(script).toHaveTextContent("Run this in the database orders");
    expect(script).toHaveTextContent("CREATE USER [veyra_monitor] WITH PASSWORD");
    expect(script).not.toHaveTextContent("USE master");

    await user.click(within(panel).getByRole("button", { name: "Save and start watching" }));

    expect(vi.mocked(api.createSqlServer).mock.calls[0]?.[0]).toMatchObject({
      platform: "AzureSqlDatabase",
      database: "orders",
    });
  });

  it("changes a server without sending a password unless a new one is made", async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateSqlServer).mockResolvedValue(refused);
    renderAt("/settings?section=Databases");

    await user.click(
      within(await screen.findByRole("article", { name: "sql-report-02" })).getByRole("button", { name: "Fix" }),
    );
    const panel = screen.getByRole("dialog", { name: "Change sql-report-02" });
    expect(within(panel).getByText(/The stored password stays/)).toBeVisible();
    // The name is the server's identity, so it stays as it was added (ADR 0072).
    expect(within(panel).getByRole("textbox", { name: /Name in Veyra/ })).toHaveAttribute("readonly");
    // The stored password is never shown back, so the grants alone bring the login up to date (VEY-129).
    const grants = within(panel).getByLabelText("Grants script");
    expect(grants).toHaveTextContent("GRANT VIEW SERVER STATE TO [veyra_monitor];");
    expect(grants).not.toHaveTextContent("CREATE LOGIN");
    expect(grants).not.toHaveTextContent("PASSWORD");
    expect(within(panel).getByRole("button", { name: "Copy the grants" })).toBeVisible();
    await user.click(within(panel).getByRole("button", { name: "Save changes" }));

    expect(vi.mocked(api.updateSqlServer).mock.calls[0]?.[1].password).toBeNull();
  });

  it("gives an existing login a new password with the whole script, which also creates it if it is gone", async () => {
    const user = userEvent.setup();
    renderAt("/settings?section=Databases");

    await user.click(
      within(await screen.findByRole("article", { name: "sql-report-02" })).getByRole("button", { name: "Fix" }),
    );
    const panel = screen.getByRole("dialog", { name: "Change sql-report-02" });
    await user.click(within(panel).getByRole("button", { name: "Give the login a new password" }));

    const script = within(panel).getByLabelText("Login script");
    expect(script).toHaveTextContent("CREATE LOGIN [veyra_monitor] WITH PASSWORD");
    expect(script).toHaveTextContent("ALTER LOGIN [veyra_monitor] WITH PASSWORD");
    expect(script).toHaveTextContent("GRANT VIEW SERVER STATE TO [veyra_monitor];");
    expect(within(panel).queryByLabelText("Grants script")).not.toBeInTheDocument();
  });

  it("removes a server after a second click", async () => {
    const user = userEvent.setup();
    vi.mocked(api.deleteSqlServer).mockResolvedValue(undefined);
    renderAt("/settings?section=Databases");

    const card = await screen.findByRole("article", { name: "sql-prod-01" });
    await user.click(within(card).getByRole("button", { name: "Remove" }));
    await user.click(within(card).getByRole("button", { name: "Remove sql-prod-01" }));

    expect(api.deleteSqlServer).toHaveBeenCalledWith("s1");
  });
});

describe("The agent's state on Database monitoring", () => {
  it("says quietly which agent reads the servers when it is online", async () => {
    renderAt("/settings?section=Databases");

    const strip = await screen.findByRole("status", { name: "Agent" });
    expect(strip).toHaveTextContent("Read by the built-in agent · Online · version 0.140.1");
    expect(within(strip).getByRole("link", { name: "Agents ›" })).toHaveAttribute("href", "/settings?section=Agents");
    expect(screen.getByRole("button", { name: "+ Add SQL Server" })).toBeEnabled();
  });

  it("warns, but still lets servers be added, when the agent has not connected", async () => {
    vi.mocked(api.agents).mockResolvedValue([{ ...builtIn, state: "NotConnected", lastSeenAt: null, version: null }]);
    renderAt("/settings?section=Databases");

    const strip = await screen.findByRole("status", { name: "Agent" });
    expect(strip).toHaveTextContent("The built-in agent is not running yet");
    expect(strip).toHaveTextContent("Servers added now wait for it");
    expect(within(strip).getByRole("link", { name: "How to start it ›" })).toHaveAttribute(
      "href",
      "/settings?section=Agents",
    );
    expect(screen.getByRole("button", { name: "+ Add SQL Server" })).toBeEnabled();
  });

  it("gives the Collector's reason when the agent refused its settings", async () => {
    vi.mocked(api.agents).mockResolvedValue([
      { ...builtIn, state: "ConfigurationFailed", error: 'unknown type: "sqlserverx"' },
    ]);
    renderAt("/settings?section=Databases");

    const strip = await screen.findByRole("status", { name: "Agent" });
    expect(strip).toHaveTextContent("The built-in agent refused its settings");
    expect(strip).toHaveTextContent('unknown type: "sqlserverx"');
  });

  it("explains that the built-in agent is needed, and keeps Add closed, when there is no agent", async () => {
    vi.mocked(api.agents).mockResolvedValue([]);
    vi.mocked(api.sqlServers).mockResolvedValue([]);
    renderAt("/settings?section=Databases");

    const strip = await screen.findByRole("status", { name: "Agent" });
    expect(strip).toHaveTextContent("Veyra has no agent to read database servers");
    expect(strip).toHaveTextContent("deploy/docker-compose.yml");
    const add = screen.getByRole("button", { name: "+ Add SQL Server" });
    expect(add).toBeDisabled();
    expect(add).toHaveAccessibleDescription("Needs an agent first");
  });
});

describe("Agents", () => {
  it("shows the built-in agent with where it runs and its version", async () => {
    renderAt("/settings?section=Agents");

    const agent = await screen.findByRole("article", { name: "Built-in agent" });
    expect(within(agent).getByText("Online")).toBeVisible();
    expect(
      within(agent).getByText(/Beside Veyra on veyra-agent · reads 2 database servers · version 0.140.1/),
    ).toBeVisible();
  });

  it("explains an agent's state with a question mark beside it", async () => {
    const user = userEvent.setup();
    renderAt("/settings?section=Agents");

    const agent = await screen.findByRole("article", { name: "Built-in agent" });
    await user.click(within(agent).getByRole("button", { name: "What Online means" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/polls Veyra/);
  });

  it("says the built-in agent's version should match Veyra's and how to make it (VEY-127)", async () => {
    vi.mocked(api.agents).mockResolvedValue([
      { ...builtIn, version: "0.139.0", expectedVersion: "0.140.1", versionState: "Outdated" },
    ]);
    renderAt("/settings?section=Agents");

    const agent = await screen.findByRole("article", { name: "Built-in agent" });
    expect(within(agent).getByText("Outdated")).toBeVisible();
    expect(within(agent).getByText(/0.139.0, Veyra expects 0.140.1/)).toBeVisible();
    expect(within(agent).getByText(/moves with Veyra's containers/)).toBeVisible();
    expect(within(agent).queryByRole("button", { name: "New code" })).toBeNull();
  });

  it("says what the agent costs on its machine (VEY-135)", async () => {
    vi.mocked(api.agents).mockResolvedValue([{ ...builtIn, cpuCores: 0.1, memoryBytes: 125_829_120 }]);
    renderAt("/settings?section=Agents");

    const agent = await screen.findByRole("article", { name: "Built-in agent" });
    expect(within(agent).getByText("Uses 10% of one CPU core and 120 MB of memory")).toBeVisible();
  });

  it("says what to check when the built-in agent never connected", async () => {
    vi.mocked(api.agents).mockResolvedValue([{ ...builtIn, state: "NotConnected", lastSeenAt: null, version: null }]);
    renderAt("/settings?section=Agents");

    const agent = await screen.findByRole("article", { name: "Built-in agent" });
    expect(within(agent).getByText("Not connected yet")).toBeVisible();
    expect(within(agent).getByText(/check that the agent container runs/)).toBeVisible();
  });

  it("explains how the built-in agent runs, folded away while it is online", async () => {
    const user = userEvent.setup();
    renderAt("/settings?section=Agents");

    const guide = await screen.findByRole("group", { name: "How the built-in agent runs" });
    expect(guide).not.toHaveAttribute("open");

    await user.click(within(guide).getByText("How the built-in agent runs"));

    expect(guide).toHaveAttribute("open");
    expect(within(guide).getByText(/comes with Veyra's Docker Compose deployment/)).toBeVisible();
    expect(within(guide).getByLabelText("Check that it runs")).toHaveTextContent(
      "docker compose -f deploy/docker-compose.yml ps agent",
    );
  });

  it("opens the explanation, with the command to start it, when the agent has not connected", async () => {
    const user = userEvent.setup();
    vi.mocked(api.agents).mockResolvedValue([{ ...builtIn, state: "NotConnected", lastSeenAt: null, version: null }]);
    renderAt("/settings?section=Agents");

    const guide = await screen.findByRole("group", { name: "How the built-in agent runs" });
    expect(guide).toHaveAttribute("open");
    const start = within(guide).getByLabelText("Start it");
    expect(start).toHaveTextContent("docker compose -f deploy/docker-compose.yml up -d --no-deps agent");

    await user.click(within(guide).getByRole("button", { name: "Copy: Start it" }));

    expect(await navigator.clipboard.readText()).toBe(
      "docker compose -f deploy/docker-compose.yml up -d --no-deps agent",
    );
  });

  it("opens the explanation when there is no agent at all", async () => {
    vi.mocked(api.agents).mockResolvedValue([]);
    renderAt("/settings?section=Agents");

    const guide = await screen.findByRole("group", { name: "How the built-in agent runs" });
    expect(guide).toHaveAttribute("open");
    expect(within(guide).getByLabelText("Start Veyra with its agent")).toHaveTextContent(
      "docker compose -f deploy/docker-compose.yml up -d --build",
    );
  });
});

describe("Agents in other networks", () => {
  const remote: Agent = {
    ...builtIn,
    id: "a2",
    name: "Company network",
    placement: "Remote",
    state: "NotConnected",
    version: null,
    hostName: null,
    operatingSystem: null,
    lastSeenAt: null,
    servers: 0,
    installed: false,
    codeExpiresAt: null,
  };

  it("adds an agent and shows its one-time code with the line that installs it on Windows or Linux", async () => {
    const user = userEvent.setup();
    vi.mocked(api.addAgent).mockResolvedValue({
      agent: remote,
      code: "K7QM-4TWX-9PRA",
      expiresAt: "2026-11-13T19:23:00Z",
    });
    renderAt("/settings?section=Agents");

    await user.click(await screen.findByRole("button", { name: "Add an agent" }));
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Company network");
    await user.click(screen.getByRole("button", { name: "Add agent" }));

    const box = await screen.findByRole("region", { name: "Install Company network" });
    expect(within(box).getByText("K7QM-4TWX-9PRA")).toBeVisible();
    expect(within(box).getByRole("tab", { name: "Windows" })).toHaveAttribute("aria-selected", "true");
    expect(within(box).getByLabelText("Install command")).toHaveTextContent(
      `irm ${window.location.origin}/v1/agents/install.ps1 | iex; Install-VeyraAgent -Code K7QM-4TWX-9PRA`,
    );
    expect(within(box).getByRole("status")).toHaveTextContent("Waiting for Company network to connect");

    await user.click(within(box).getByRole("tab", { name: "Linux" }));

    expect(within(box).getByLabelText("Install command")).toHaveTextContent(
      `curl -fsSL ${window.location.origin}/v1/agents/install.sh | sudo sh -s -- --code K7QM-4TWX-9PRA`,
    );
    expect(api.addAgent).toHaveBeenCalledWith("Company network");
  });

  it("marks an outdated agent with both versions and the line that updates it on its machine (VEY-127)", async () => {
    const user = userEvent.setup();
    const outdated: Agent = {
      ...remote,
      state: "Online",
      installed: true,
      version: "0.139.0",
      expectedVersion: "0.140.1",
      versionState: "Outdated",
      operatingSystem: "Windows Server 2022 Datacenter",
      lastSeenAt: new Date().toISOString(),
    };
    vi.mocked(api.agents).mockResolvedValue([builtIn, outdated]);
    renderAt("/settings?section=Agents");

    const agent = await screen.findByRole("article", { name: "Company network" });
    expect(within(agent).getByText("Outdated")).toBeVisible();
    expect(within(agent).getByText(/0.139.0, Veyra expects 0.140.1/)).toBeVisible();
    expect(within(agent).getByText(/its key, settings, and database servers stay/)).toBeVisible();

    // Its machine runs Windows, so only the PowerShell line, and how to run it on an Azure VM without signing in.
    expect(within(agent).getByLabelText("Update on Windows")).toHaveTextContent(
      `irm ${window.location.origin}/v1/agents/install.ps1 | iex; Update-VeyraAgent`,
    );
    expect(within(agent).queryByLabelText("Update on Linux")).toBeNull();
    expect(within(agent).getByText(/Run command/)).toBeVisible();

    // An update needs no new code, so the card offers none.
    expect(within(agent).queryByRole("button", { name: "New code" })).toBeNull();
    await user.click(within(agent).getByRole("button", { name: "What Outdated means" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/installed with an older Veyra/);

    // The built-in agent matches, so it says nothing about its version.
    const builtInCard = screen.getByRole("article", { name: "Built-in agent" });
    expect(within(builtInCard).queryByText("Outdated")).toBeNull();
  });

  it("gives both update lines when the agent has not said its system (VEY-127)", async () => {
    vi.mocked(api.agents).mockResolvedValue([
      {
        ...remote,
        state: "Online",
        installed: true,
        version: "0.139.0",
        expectedVersion: "0.140.1",
        versionState: "Outdated",
        lastSeenAt: new Date().toISOString(),
      },
    ]);
    renderAt("/settings?section=Agents");

    const agent = await screen.findByRole("article", { name: "Company network" });
    expect(await within(agent).findByLabelText("Update on Windows")).toBeVisible();
    expect(within(agent).getByLabelText("Update on Linux")).toHaveTextContent(
      `curl -fsSL ${window.location.origin}/v1/agents/install.sh | sudo sh -s -- --update`,
    );
  });

  it("marks an agent newer than Veyra expects (VEY-127)", async () => {
    vi.mocked(api.agents).mockResolvedValue([
      {
        ...remote,
        state: "Online",
        installed: true,
        version: "0.142.0",
        expectedVersion: "0.140.1",
        versionState: "Newer",
        lastSeenAt: new Date().toISOString(),
      },
    ]);
    renderAt("/settings?section=Agents");

    const agent = await screen.findByRole("article", { name: "Company network" });
    expect(within(agent).getByText("Newer")).toBeVisible();
    expect(within(agent).getByText(/0.142.0, Veyra expects 0.140.1/)).toBeVisible();
    expect(within(agent).getByText(/after Veyra was rolled back/)).toBeVisible();
  });

  it("says when the new agent has connected", async () => {
    const user = userEvent.setup();
    vi.mocked(api.addAgent).mockResolvedValue({
      agent: remote,
      code: "K7QM-4TWX-9PRA",
      expiresAt: "2026-11-13T19:23:00Z",
    });
    vi.mocked(api.agents)
      .mockResolvedValueOnce([builtIn])
      .mockResolvedValue([builtIn, { ...remote, state: "Online", installed: true, version: "0.140.1" }]);
    renderAt("/settings?section=Agents");

    await user.click(await screen.findByRole("button", { name: "Add an agent" }));
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Company network");
    await user.click(screen.getByRole("button", { name: "Add agent" }));

    const box = await screen.findByRole("region", { name: "Install Company network" });
    await waitFor(() => expect(within(box).getByRole("status")).toHaveTextContent("Company network is connected"));
  });

  it("gives an agent that is not installed yet a new code", async () => {
    const user = userEvent.setup();
    vi.mocked(api.agents).mockResolvedValue([builtIn, remote]);
    vi.mocked(api.newAgentCode).mockResolvedValue({ code: "ABCD-EFGH-JKLM", expiresAt: "2026-11-13T19:23:00Z" });
    renderAt("/settings?section=Agents");

    const card = await screen.findByRole("article", { name: "Company network" });
    expect(within(card).getByText("Not installed yet")).toBeVisible();
    await user.click(within(card).getByRole("button", { name: "New code" }));

    const box = await screen.findByRole("region", { name: "Install Company network" });
    expect(within(box).getByText("ABCD-EFGH-JKLM")).toBeVisible();
    expect(api.newAgentCode).toHaveBeenCalledWith("a2");
  });

  it("removes an agent after a second click, with the lines that uninstall it", async () => {
    const user = userEvent.setup();
    vi.mocked(api.agents).mockResolvedValue([builtIn, { ...remote, state: "Online", installed: true }]);
    vi.mocked(api.deleteAgent).mockResolvedValue(undefined);
    renderAt("/settings?section=Agents");

    const card = await screen.findByRole("article", { name: "Company network" });
    await user.click(within(card).getByRole("button", { name: "Remove" }));

    expect(within(card).getByLabelText("Uninstall on Windows")).toHaveTextContent("Uninstall-VeyraAgent");
    expect(within(card).getByLabelText("Uninstall on Linux")).toHaveTextContent("--uninstall");
    await user.click(within(card).getByRole("button", { name: "Remove Company network" }));

    expect(api.deleteAgent).toHaveBeenCalledWith("a2");
  });

  it("offers no removal for the built-in agent", async () => {
    renderAt("/settings?section=Agents");

    const card = await screen.findByRole("article", { name: "Built-in agent" });
    expect(within(card).queryByRole("button", { name: "Remove" })).toBeNull();
  });
});

describe("Database monitoring and agents for a person who may only read Settings (ADR 0047)", () => {
  const remote: Agent = {
    ...builtIn,
    id: "a2",
    name: "Company network",
    placement: "Remote",
    state: "Offline",
    installed: true,
    host: true,
  };

  beforeEach(() => {
    vi.mocked(api.currentSession).mockResolvedValue({
      ...sessionWith("Editor", settingsViewerAccess),
      look: admin.look,
    });
  });

  it("shows each server and its state, with nothing to add, fix, edit, or remove", async () => {
    renderAt("/settings?section=Databases");

    const prod = await screen.findByRole("article", { name: "sql-prod-01" });
    expect(screen.getByRole("note")).toHaveTextContent("Only Admins change these settings.");
    expect(within(prod).getByText("Receiving")).toBeVisible();
    expect(within(prod).getByRole("link", { name: "Open" })).toBeVisible();
    expect(within(prod).queryByRole("button")).toBeNull();
    expect(within(screen.getByRole("article", { name: "sql-report-02" })).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("button", { name: "+ Add SQL Server" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "+ Add PostgreSQL" })).not.toBeInTheDocument();
  });

  it("shows each agent and what it watches, with the switches off and nothing to add or remove", async () => {
    vi.mocked(api.agents).mockResolvedValue([builtIn, remote]);
    renderAt("/settings?section=Agents");

    const card = await screen.findByRole("article", { name: "Company network" });
    expect(within(card).getByRole("switch", { name: "Watch this host" })).toBeChecked();
    expect(within(card).getByRole("switch", { name: "Watch this host" })).toBeDisabled();
    expect(within(card).getByRole("textbox", { name: "Environment" })).toBeDisabled();
    expect(within(card).queryByRole("button", { name: "New code" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "Remove" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add an agent" })).not.toBeInTheDocument();
  });

  it("keeps Add, Fix, and Remove for an Admin", async () => {
    vi.mocked(api.currentSession).mockResolvedValue(admin);
    renderAt("/settings?section=Databases");

    const report = await screen.findByRole("article", { name: "sql-report-02" });
    expect(within(report).getByRole("button", { name: "Fix" })).toBeEnabled();
    expect(within(report).getByRole("button", { name: "Remove" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "+ Add SQL Server" })).toBeEnabled();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });
});

/** Whether a part shows in Simple: it sits under no Advanced-only part (VEY-242). */
function inSimpleView(part: HTMLElement): boolean {
  return part.closest(".advanced-only") === null;
}

/** Renders one page of Settings by itself, in the view kept in the browser, which is Simple until chosen. */
function renderPage(page: ReactElement) {
  return render(<MemoryRouter>{page}</MemoryRouter>);
}

describe("Database monitoring and agents in Simple (VEY-242)", () => {
  const offline: Agent = {
    ...builtIn,
    id: "a2",
    name: "Company network",
    placement: "Remote",
    state: "Offline",
    installed: true,
  };

  it("DatabaseMonitoring_Simple_SaysHowManyNeedYouAndOffersTheListInAdvanced", async () => {
    const { container } = renderPage(<DatabaseMonitoring />);

    const report = await screen.findByRole("article", { name: "sql-report-02" });
    const counts = inSimple(container);

    expect(counts.figures.length).toBeLessThanOrEqual(4);
    expect(counts.charts.length).toBeLessThanOrEqual(1);
    expect(container.querySelector(".monitor-summary")).toHaveTextContent(
      "2 database servers · 1 needs you · Show them",
    );
    // The list of servers is Advanced, the one that needs you too: Simple counts, the browser hides no row (VEY-242).
    expect(inSimpleView(report)).toBe(false);
    expect(inSimpleView(screen.getByRole("article", { name: "sql-prod-01" }))).toBe(false);
    expect(inSimpleView(screen.getByRole("button", { name: "+ Add SQL Server" }))).toBe(true);
    // The quiet line of a running agent, and the rules, are Veyra's plumbing and configuration.
    expect(inSimpleView(screen.getByRole("status", { name: "Agent" }))).toBe(false);
    expect(inSimpleView(screen.getByRole("link", { name: "Alert rules ›" }))).toBe(false);
  });

  it("DatabaseMonitoring_SimpleAgentDown_ShowsTheAgentNotice", async () => {
    vi.mocked(api.agents).mockResolvedValue([{ ...builtIn, state: "Offline" }]);
    renderPage(<DatabaseMonitoring />);

    await screen.findByRole("article", { name: "sql-report-02" });

    expect(inSimpleView(screen.getByRole("status", { name: "Agent" }))).toBe(true);
  });

  it("DatabaseMonitoring_SimpleAllWell_SaysSo", async () => {
    vi.mocked(api.sqlServers).mockResolvedValue([receiving]);
    renderPage(<DatabaseMonitoring />);

    expect(await screen.findByText(/^1 database server · all receiving/)).toBeInTheDocument();
  });

  it("AgentsPanel_Simple_SaysHowManyNeedYouAndOffersTheListInAdvanced", async () => {
    vi.mocked(api.agents).mockResolvedValue([builtIn, offline]);
    const { container } = renderPage(<AgentsPanel />);

    const down = await screen.findByRole("article", { name: "Company network" });
    const counts = inSimple(container);

    expect(counts.figures.length).toBeLessThanOrEqual(4);
    expect(counts.charts.length).toBeLessThanOrEqual(1);
    expect(container.querySelector(".monitor-summary")).toHaveTextContent("2 agents · 1 needs you · Show them");
    expect(inSimpleView(down)).toBe(false);
    expect(inSimpleView(screen.getByRole("article", { name: "Built-in agent" }))).toBe(false);
    // How the built-in agent runs is plumbing while it runs.
    expect(inSimpleView(screen.getByRole("group", { name: "How the built-in agent runs" }))).toBe(false);
    expect(inSimpleView(screen.getByRole("button", { name: "Add an agent" }))).toBe(true);
  });

  it("AgentsPanel_SimpleOutdated_CountsItAsNeedingYou", async () => {
    vi.mocked(api.agents).mockResolvedValue([{ ...offline, state: "Online", versionState: "Outdated" }]);
    renderPage(<AgentsPanel />);

    const outdated = await screen.findByRole("article", { name: "Company network" });

    expect(inSimpleView(outdated)).toBe(false);
    expect(screen.getByText(/^1 agent · 1 needs you/)).toBeInTheDocument();
  });
});
