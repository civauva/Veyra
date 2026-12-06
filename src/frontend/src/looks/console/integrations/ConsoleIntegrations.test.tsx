import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import type { Session, SqlServer } from "../../../api/types";
import { integrationList, moduleCatalog, prodDetails, wizardAgents } from "../../../integrations/testIntegrations";
import { serverOverview } from "../../../metrics/database/testServerOverview";
import { sqlServers } from "../../../settings/testMonitoring";
import { SignedIn } from "../../../test/signedIn";
import { expectNoDeadMarks } from "../../../ui/instruments";
import { adminAccess, previewSession, sessionWith, settingsViewerAccess } from "../../../users/testAccess";
import { ConsoleIntegration } from "./ConsoleIntegration";
import { ConsoleIntegrationNew } from "./ConsoleIntegrationNew";
import { ConsoleIntegrations } from "./ConsoleIntegrations";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      integrations: vi.fn(),
      sqlServerIntegration: vi.fn(),
      integrationModules: vi.fn(),
      agents: vi.fn(),
      databaseOverview: vi.fn(),
      databaseBackups: vi.fn(),
      sqlServers: vi.fn(),
      updateSqlServer: vi.fn(),
    },
  };
});

/** A person whose teams open Integrations and Settings to view, and nothing more of them (ADR 0047). */
const viewer = sessionWith("Editor", settingsViewerAccess);

/** An Admin, who changes everything. */
const admin = sessionWith("Admin", adminAccess);

/** The address the router is at, for a test to read after a mark opens. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}`}</p>;
}

function renderAs(session: Session, path: string) {
  return render(
    <SignedIn session={session}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/integrations" element={<ConsoleIntegrations />} />
          <Route path="/integrations/sqlserver/new" element={<ConsoleIntegrationNew />} />
          <Route path="/integrations/sqlserver/:id" element={<ConsoleIntegration />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  vi.mocked(api.integrations).mockResolvedValue(integrationList);
  vi.mocked(api.sqlServerIntegration).mockResolvedValue(prodDetails);
  vi.mocked(api.integrationModules).mockResolvedValue(moduleCatalog);
  vi.mocked(api.agents).mockResolvedValue(wizardAgents);
  // The server's key health is not what these tests look at: it stays reading.
  vi.mocked(api.databaseOverview).mockReturnValue(new Promise(() => undefined));
  vi.mocked(api.databaseBackups).mockReturnValue(new Promise(() => undefined));
});

describe("Console integrations for a person who may only read them (ADR 0047)", () => {
  it("ConsoleIntegrations_ViewOnly_ListsTheServersWithoutAddAndSaysOnlyAdminsChangeThem", async () => {
    renderAs(viewer, "/integrations");

    expect(await screen.findByRole("link", { name: prodDetails.integration.name })).toBeVisible();
    expect(screen.getByRole("note")).toHaveTextContent("Only Admins change these settings.");
    expect(screen.queryByRole("link", { name: "+ Add SQL Server" })).not.toBeInTheDocument();
  });

  it("ConsoleIntegrations_Admin_OffersAddAndNoNotice", async () => {
    renderAs(admin, "/integrations");

    expect(await screen.findByRole("link", { name: prodDetails.integration.name })).toBeVisible();
    expect(screen.getByRole("link", { name: "+ Add SQL Server" })).toBeVisible();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("ConsoleIntegration_ViewOnly_ShowsThePackageWithoutEditValidateUpdateOrRemove", async () => {
    renderAs(viewer, `/integrations/sqlserver/${prodDetails.integration.id}`);

    const actions = await screen.findByRole("region", { name: "Actions" });
    expect(within(actions).getByText("Only Admins update, roll back, or remove an integration.")).toBeVisible();
    expect(within(actions).queryByRole("button", { name: /Update|Roll back|Remove/ })).toBeNull();
    expect(screen.getByRole("note")).toHaveTextContent("Only Admins change these settings.");
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Validate now" })).not.toBeInTheDocument();
  });

  it("ConsoleIntegration_AzureSqlDatabase_GivesTheDatabasesGrantsNotTheServers", async () => {
    vi.mocked(api.sqlServerIntegration).mockResolvedValue({
      ...prodDetails,
      package: { ...prodDetails.package, platform: "AzureSqlDatabase", database: "orders" },
    });
    renderAs(viewer, `/integrations/sqlserver/${prodDetails.integration.id}?tab=permissions`);

    const script = await screen.findByLabelText("Grants script");
    expect(script).toHaveTextContent("-- Run this in the database orders");
    expect(script).toHaveTextContent("GRANT VIEW DATABASE STATE TO [veyra_monitor];");
    expect(script).not.toHaveTextContent("USE msdb");
  });

  it("ConsoleIntegration_ViewOnly_ShowsTheModulesSwitchedOffWithoutSave", async () => {
    renderAs(viewer, `/integrations/sqlserver/${prodDetails.integration.id}?tab=configuration`);

    const modules = await screen.findByRole("region", { name: "Modules" });
    const boxes = await within(modules).findAllByRole("checkbox");
    expect(boxes.length).toBeGreaterThan(0);
    boxes.forEach((box) => expect(box).toBeDisabled());
    expect(within(modules).queryByRole("button", { name: "Save changes" })).toBeNull();
  });

  it("ConsoleIntegration_KeepPlanValues_IsSavedWithTheModules", async () => {
    const user = userEvent.setup();
    vi.mocked(api.sqlServers).mockResolvedValue([{ ...(sqlServers[0] as SqlServer), id: prodDetails.integration.id }]);
    vi.mocked(api.updateSqlServer).mockResolvedValue({ ...(sqlServers[0] as SqlServer), keepPlanValues: true });
    renderAs(admin, `/integrations/sqlserver/${prodDetails.integration.id}?tab=configuration`);

    const keep = await screen.findByRole("checkbox", { name: "Keep parameter values in plans" });
    expect(keep).not.toBeChecked();
    await user.click(keep);
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    expect(vi.mocked(api.updateSqlServer).mock.calls[0]?.[1]).toMatchObject({ keepPlanValues: true });
  });

  it("ConsoleIntegration_Preview_SaysNothingCanBeChanged", async () => {
    renderAs(previewSession(), `/integrations/sqlserver/${prodDetails.integration.id}`);

    expect(await screen.findByRole("region", { name: "Actions" })).toBeVisible();
    expect(screen.getByRole("note")).toHaveTextContent("Read-only preview — nothing can be changed.");
    expect(screen.queryByRole("button", { name: "Validate now" })).not.toBeInTheDocument();
  });

  it("ConsoleIntegration_Admin_KeepsEveryAction", async () => {
    renderAs(admin, `/integrations/sqlserver/${prodDetails.integration.id}`);

    const actions = await screen.findByRole("region", { name: "Actions" });
    expect(within(actions).getByRole("button", { name: "Remove integration" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Edit" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Validate now" })).toBeEnabled();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  // Each module opens the area of Console's SQL Server page that shows what it reads; Core opens its Now.
  it.each([
    ["Core", ""],
    ["Activity and blocking", "/live"],
    ["Queries", "/queries"],
    ["Storage", "/storage"],
    ["Backups", "/backups"],
    ["Jobs", "/jobs"],
    ["Events", "/events"],
    ["Configuration", "/server"],
    ["Indexes", "/queries"],
  ])("ConsoleIntegration_CollectedMetrics_%s_OpensItsAreaOfTheServer", async (module, area) => {
    vi.mocked(api.sqlServerIntegration).mockResolvedValue({
      ...prodDetails,
      modules: prodDetails.modules.map((each) => ({ ...each, enabled: true })),
    });
    renderAs(viewer, `/integrations/sqlserver/${prodDetails.integration.id}?range=6h`);

    const collected = await screen.findByRole("region", { name: "Collected metrics" });
    expect(within(collected).getByRole("link", { name: new RegExp(`^${module}:`) })).toHaveAttribute(
      "href",
      `/databases/microsoft.sql_server/sql-prod-01${area}?range=6h`,
    );
    expectNoDeadMarks(collected);
  });

  it("ConsoleIntegration_HealthMoment_OpensTheServerThen", async () => {
    vi.mocked(api.databaseOverview).mockResolvedValue(serverOverview);
    renderAs(viewer, `/integrations/sqlserver/${prodDetails.integration.id}`);

    const health = await screen.findByRole("region", { name: "Key SQL Server health" });
    const cpu = await within(health).findByRole("application", { name: /^CPU/ });
    expectNoDeadMarks(health);

    fireEvent.focus(cpu);
    expect(within(cpu).getByRole("status")).toHaveTextContent("Click to open the server then · Enter opens");
    fireEvent.keyDown(cpu, { key: "Enter" });
    expect(screen.getByTestId("address")).toHaveTextContent(
      /^\/databases\/microsoft\.sql_server\/sql-prod-01\?from=.+&to=.+$/,
    );
  });

  it("ConsoleIntegrationNew_ViewOnly_SaysOnlyAdminsAddWithoutTheWizard", async () => {
    renderAs(viewer, "/integrations/sqlserver/new");

    expect(await screen.findByRole("note")).toHaveTextContent("Only Admins change these settings.");
    expect(screen.getByRole("heading", { level: 1, name: "Add a SQL Server" })).toBeVisible();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Test|Next/ })).not.toBeInTheDocument();
  });
});
