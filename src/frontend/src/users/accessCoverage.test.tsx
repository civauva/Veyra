import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { SignedIn } from "../test/signedIn";
import { shopCatalog } from "../topology/testTopology";
import { accessOf, adminAccess, marcoAccess, paymentsTeam, sessionWith, teams } from "./testAccess";
import { people, tomDetail, userList } from "./testUsers";
import { enforced } from "./accessCoverage";
import { PersonAccessScreen } from "./PersonAccessScreen";
import { TeamScreen } from "./TeamScreen";
import { UsersScreen } from "./UsersScreen";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      listTeams: vi.fn(),
      listUsers: vi.fn(),
      secondFactorPolicy: vi.fn(),
      topologyCatalog: vi.fn(),
      homeEnvironments: vi.fn(),
      auditRecords: vi.fn(),
      updateTeam: vi.fn(),
      user: vi.fn(),
      userAccess: vi.fn(),
      setUserTeams: vi.fn(),
      resourceServices: vi.fn(),
      resourceHosts: vi.fn(),
      resourceDatabases: vi.fn(),
    },
  };
});

/**
 * Renders one address of the access screens as an Admin.
 *
 * @param path - The address.
 */
function renderAt(path: string) {
  return render(
    <SignedIn session={sessionWith("Admin", adminAccess)}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/users" element={<UsersScreen />} />
          <Route path="/users/teams/:id" element={<TeamScreen />} />
          <Route path="/users/people/:id" element={<PersonAccessScreen />} />
        </Routes>
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  localStorage.setItem("veyra.view", "advanced");
  vi.mocked(api.listTeams).mockResolvedValue(teams);
  vi.mocked(api.listUsers).mockResolvedValue(userList);
  vi.mocked(api.secondFactorPolicy).mockResolvedValue({ requiredFor: "Admins" });
  vi.mocked(api.topologyCatalog).mockResolvedValue(shopCatalog);
  vi.mocked(api.homeEnvironments).mockResolvedValue({
    all: { condition: "Clear" },
    environments: [{ name: "production", condition: "Clear", errorRatio: 0 }],
  });
  vi.mocked(api.auditRecords).mockResolvedValue({ records: [], next: null, check: null });
  vi.mocked(api.user).mockResolvedValue({
    ...tomDetail,
    user: people.find((person) => person.id === "marco") ?? tomDetail.user,
  });
  vi.mocked(api.userAccess).mockImplementation((id) =>
    Promise.resolve(id === "marco" ? marcoAccess : accessOf(id, "Editor")),
  );
});

describe("enforced (accessCoverage)", () => {
  it("enforced_Part3_BlocksAndSensitiveDataAreOn", () => {
    expect(enforced).toEqual({ blocks: true, sensitiveData: true });
  });

  it("TeamScreen_BlocksAndSensitiveDataEnforced_OffersAndShowsThemAgain", async () => {
    const user = userEvent.setup();
    renderAt(`/users/teams/${paymentsTeam.id}`);

    const blocks = await screen.findByRole("list", { name: "Systems and blocks" });
    expect(blocks).toHaveTextContent("Billing system · 4 blocks");
    expect(screen.getByText("New blocks in these systems join automatically.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Remove sql-01 · host" }));
    await user.click(screen.getByRole("switch", { name: /Show SQL statement text/ }));

    expect(screen.getByRole("region", { name: "2 unsaved changes" })).toHaveTextContent("Blocks · SQL text on");
    expect(screen.getByRole("region", { name: "Sensitive data" })).toBeInTheDocument();
    const sees = screen.getByRole("region", { name: /^What Payments sees/ });
    expect(sees).toHaveTextContent("4 blocks");
    expect(sees).toHaveTextContent("2 of 3 sensitive kinds");
  });

  it("TeamsList_BlocksAndSensitiveDataEnforced_ShowsBlockChipsAndTheSensitiveColumn", async () => {
    renderAt("/users?section=teams");

    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);

    expect(within(table).getByRole("columnheader", { name: "Sensitive" })).toHaveClass("advanced-only");
    expect(rows[0]).toHaveTextContent("All blocks");
    await waitFor(() => expect(rows[2]).toHaveTextContent("Billing system+1"));
    expect(within(rows[2] as HTMLElement).getByText("SQL statement text hidden")).toBeInTheDocument();
    expect(screen.getByText("struck through: hidden for that team")).toBeInTheDocument();
  });

  it("PersonAccessScreen_BlocksAndSensitiveDataEnforced_SaysWhichTeamGivesEach", async () => {
    renderAt("/users/people/marco");

    const scope = await screen.findByRole("region", { name: "Scope" });
    expect(scope).toHaveTextContent("sql-01 · hostDBA, Payments");
    await waitFor(() => expect(scope).toHaveTextContent("Billing system · 4 blocksPayments"));

    const sensitive = screen.getByRole("region", { name: "Sensitive data" });
    expect(sensitive).toHaveTextContent("SQL statement textShownfrom DBA");
    expect(sensitive).toHaveTextContent("Log message bodiesShownfrom Payments");
    expect(sensitive).toHaveTextContent("Request detailsHiddenno team allows it");
  });
});
