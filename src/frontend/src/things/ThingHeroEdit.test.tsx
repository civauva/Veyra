import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { ThingHero } from "./ThingHero";
import { forgetDisplayNames } from "./useDisplayNames";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      displayNames: vi.fn(),
      setDisplayName: vi.fn(),
      follows: vi.fn().mockResolvedValue([]),
      sqlServers: vi.fn(),
      postgresServers: vi.fn(),
      agents: vi.fn(),
    },
  };
});

/** A person with a role. */
function person(role: Session["role"]): Session {
  return {
    id: role,
    email: "dana@example.com",
    displayName: "Dana Kim",
    role,
    timeZone: "UTC",
    look: { chosen: "console", default: "console", mayChoose: true },
  };
}

/** Shows the address's query, so a test can see what the sheet put there. */
function Query() {
  return <output aria-label="Query">{useLocation().search}</output>;
}

/** A database server's header for a person, at an address. */
function renderHero(role: Session["role"], at = "/databases/microsoft.sql_server/sql-prod-01") {
  return render(
    <SignedIn session={person(role)}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <ThingHero
                  kind="database"
                  name="sql-prod-01"
                  state={null}
                  pin="database::microsoft.sql_server sql-prod-01"
                  facts={[]}
                />
                <Query />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  forgetDisplayNames();
  vi.mocked(api.displayNames).mockResolvedValue({ items: [] });
  vi.mocked(api.setDisplayName).mockResolvedValue(undefined);
  vi.mocked(api.agents).mockResolvedValue([]);
  vi.mocked(api.sqlServers).mockResolvedValue([]);
});

describe("ThingHero editing (ADR 0072)", () => {
  it("ThingHero_DisplayName_HeadsThePageWithTheNameInTelemetryUnderIt", async () => {
    vi.mocked(api.displayNames).mockResolvedValue({
      items: [{ kind: "database", name: "microsoft.sql_server sql-prod-01", displayName: "Orders database" }],
    });

    renderHero("Viewer");

    expect(await screen.findByRole("heading", { level: 1, name: "Orders database" })).toBeInTheDocument();
    expect(screen.getByTitle("Its name in telemetry")).toHaveTextContent("sql-prod-01");
  });

  it("ThingHero_Viewer_HasNoEditAndNoPencil", async () => {
    renderHero("Viewer");

    await waitFor(() => expect(api.displayNames).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Give it a display name/ })).not.toBeInTheDocument();
  });

  it("ThingHero_AdminEdits_OpensTheSheetInTheAddressAndSavesTheDisplayName", async () => {
    const user = userEvent.setup();
    renderHero("Admin");

    await user.click(screen.getByRole("button", { name: "Edit" }));

    expect(screen.getByLabelText("Query")).toHaveTextContent("?edit=name");
    const sheet = screen.getByRole("dialog", { name: "Edit SQL Server sql-prod-01" });
    expect(within(sheet).getByText("microsoft.sql_server sql-prod-01")).toBeInTheDocument();
    await user.type(within(sheet).getByRole("textbox", { name: /Display name/ }), "Orders database");
    await user.click(within(sheet).getByRole("button", { name: "Save changes" }));

    expect(api.setDisplayName).toHaveBeenCalledWith("database", "microsoft.sql_server sql-prod-01", "Orders database");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("heading", { level: 1, name: "Orders database" })).toBeInTheDocument();
    expect(screen.getByLabelText("Query")).toBeEmptyDOMElement();
  });

  it("ThingHero_SheetOpenedFromTheAddress_FillsTheDisplayNameOnceItIsRead", async () => {
    vi.mocked(api.displayNames).mockResolvedValue({
      items: [{ kind: "database", name: "microsoft.sql_server sql-prod-01", displayName: "Orders database" }],
    });

    renderHero("Admin", "/databases/microsoft.sql_server/sql-prod-01?edit=name");

    const sheet = screen.getByRole("dialog");
    await waitFor(() =>
      expect(within(sheet).getByRole("textbox", { name: /Display name/ })).toHaveValue("Orders database"),
    );
    expect(within(sheet).queryByText("changed")).not.toBeInTheDocument();
  });

  it("ThingHero_KeyE_OpensTheSheetAndEscapeClosesIt", async () => {
    const user = userEvent.setup();
    renderHero("Admin");

    await user.keyboard("e");
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("ThingHero_ConnectionTab_FromTheAddress_ShowsTheServersOwnForm", async () => {
    vi.mocked(api.sqlServers).mockResolvedValue([
      {
        id: "s1",
        name: "sql-prod-01",
        address: "10.0.4.21",
        port: 1433,
        environment: "production",
        agentId: null,
        login: "veyra_monitor",
        encryption: "Required",
        platform: "SqlServer",
        database: null,
        state: "Receiving",
      } as never,
    ]);

    renderHero("Admin", "/databases/microsoft.sql_server/sql-prod-01?edit=connection");

    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByRole("tab", { name: "Connection" })).toHaveAttribute("aria-selected", "true");
    expect(await within(sheet).findByRole("textbox", { name: "Address" })).toHaveValue("10.0.4.21");
    expect(within(sheet).getByRole("textbox", { name: /Name in Veyra/ })).toHaveAttribute("readonly");
  });

  it("ThingHero_Pencil_RenamesInPlace", async () => {
    const user = userEvent.setup();
    vi.mocked(api.setDisplayName).mockResolvedValue({
      kind: "database",
      name: "microsoft.sql_server sql-prod-01",
      displayName: "Orders",
    });
    renderHero("Admin");

    await user.click(screen.getByRole("button", { name: "Give it a display name" }));
    await user.type(screen.getByRole("textbox", { name: "Display name" }), "Orders{Enter}");

    expect(api.setDisplayName).toHaveBeenCalledWith("database", "microsoft.sql_server sql-prod-01", "Orders");
    expect(await screen.findByRole("heading", { level: 1, name: "Orders" })).toBeInTheDocument();
  });
});
