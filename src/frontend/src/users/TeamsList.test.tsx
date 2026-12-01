import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { shopCatalog } from "../topology/testTopology";
import { accessOf, adminAccess, sessionWith, supportTeam, teams } from "./testAccess";
import { userList } from "./testUsers";
import { UsersScreen } from "./UsersScreen";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      listUsers: vi.fn(),
      secondFactorPolicy: vi.fn(),
      listTeams: vi.fn(),
      topologyCatalog: vi.fn(),
      auditRecords: vi.fn(),
      setUserTeams: vi.fn(),
    },
  };
});

function renderTeams(session: Session = sessionWith("Admin", adminAccess), path = "/users?section=teams") {
  return render(
    <SignedIn session={session}>
      <MemoryRouter initialEntries={[path]}>
        <UsersScreen />
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  localStorage.setItem("veyra.view", "advanced");
  vi.mocked(api.listUsers).mockResolvedValue(userList);
  vi.mocked(api.secondFactorPolicy).mockResolvedValue({ requiredFor: "Admins" });
  vi.mocked(api.listTeams).mockResolvedValue(teams);
  vi.mocked(api.topologyCatalog).mockResolvedValue(shopCatalog);
  vi.mocked(api.auditRecords).mockResolvedValue({
    records: [
      {
        sequence: 41,
        chainedAt: "2026-11-29T10:00:00Z",
        time: "2026-11-29T10:00:00Z",
        service: "veyra",
        environment: null,
        action: "veyra.access.team.changed",
        actor: "dana.kim@example.com",
        target: "DBA",
        outcome: "success",
        body: "dana.kim@example.com changed the team DBA: SQL text on.",
        traceId: null,
        spanId: null,
        attributes: {},
        resourceAttributes: {},
        previousHash: "",
        hash: "",
      },
    ],
    next: null,
    check: null,
  });
  vi.mocked(api.setUserTeams).mockImplementation((id) => Promise.resolve(accessOf(id, "Viewer")));
});

describe("TeamsList", () => {
  it("TeamsList_EveryTeam_ShowsItsMembersScopeAreasAndGroup", async () => {
    renderTeams();

    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);

    expect(rows.map((row) => within(row).getByRole("rowheader").querySelector("a")?.textContent)).toEqual([
      "Everyone (today's access)",
      "DBA",
      "Payments",
      "Support",
    ]);
    expect(rows[0]).toHaveTextContent("Built-in");
    expect(rows[0]).toHaveTextContent("All environments");
    expect(rows[0]).toHaveTextContent("All blocks");
    expect(rows[0]).toHaveTextContent("11 areasas role allows");
    expect(rows[0]).toHaveTextContent("managed in Veyra");
    expect(rows[2]).toHaveTextContent("production");
    // The server enforces block scope and sensitive data (VEY-134 part 3), so both show.
    await waitFor(() => expect(rows[2]).toHaveTextContent("Billing system"));
    expect(rows[2]).toHaveTextContent("10 areas1 can edit");
    expect(rows[2]).toHaveTextContent("sg-veyra-payments");
    expect(rows[2]).toHaveTextContent("2 people");
    expect(rows[3]).toHaveTextContent("4 areasview only");
    expect(within(rows[2] as HTMLElement).getByText("SQL statement text hidden")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Teams 4" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "People 8" })).toHaveAttribute("aria-selected", "false");
  });

  it("TeamsList_SimpleView_MarksTheDetailsAdvancedOnly", async () => {
    renderTeams();

    const table = await screen.findByRole("table");

    for (const name of ["Scope", "Single sign-on"]) {
      expect(within(table).getByRole("columnheader", { name })).toHaveClass("advanced-only");
    }

    expect(within(table).getByRole("columnheader", { name: "Sensitive" })).toHaveClass("advanced-only");
    expect(screen.getByText("struck through: hidden for that team")).toBeInTheDocument();

    expect(within(table).getByRole("columnheader", { name: "Areas" })).not.toHaveClass("advanced-only");
    expect(screen.getByRole("main")).toHaveAttribute("data-view", "advanced");
    expect(await screen.findByRole("region", { name: "Recent changes" })).toHaveClass("advanced-only");
    expect(screen.getByText("dana.kim@example.com changed the team DBA: SQL text on.")).toBeInTheDocument();
    expect(vi.mocked(api.auditRecords).mock.calls[0]?.[0].get("action")).toBe("veyra.access.team*");
  });

  it("TeamsList_PersonInNoTeam_IsWarnedAboutAndAddedToATeam", async () => {
    const user = userEvent.setup();
    renderTeams();

    const lonely = await screen.findByRole("list", { name: "People in no team" });
    // Mei signs in but is in no team; Sam is switched off and the Admins see everything anyway.
    expect(within(lonely).getAllByRole("listitem")).toHaveLength(1);
    expect(lonely).toHaveTextContent("Mei Chen has no team");
    expect(lonely).toHaveTextContent("sees nothing yet");

    await user.click(within(lonely).getByRole("button", { name: "Add to a team" }));
    const dialog = screen.getByRole("dialog", { name: "Mei's teams" });
    expect(dialog).toHaveTextContent("No team: Mei sees nothing until added to one.");
    await user.click(within(dialog).getByRole("checkbox", { name: /^Support/ }));
    await user.click(within(dialog).getByRole("button", { name: "Save teams" }));

    await waitFor(() => expect(api.setUserTeams).toHaveBeenCalledWith("mei", [supportTeam.id]));
    await waitFor(() => expect(api.listTeams).toHaveBeenCalledTimes(2));
  });

  it("TeamsList_Admin_HasNewTeamAndOpensATeam", async () => {
    renderTeams();

    expect(await screen.findByRole("link", { name: "New team" })).toHaveAttribute("href", "/users/teams/new");
    expect(screen.getByRole("link", { name: "Payments" })).toHaveAttribute("href", "/users/teams/team-payments");
  });

  it("TeamsList_ReaderWhoIsNotAnAdmin_CannotAddOrChange", async () => {
    const reader = sessionWith("Viewer", { ...accessOf("ana", "Viewer").access, areas: { users: "view" } });
    renderTeams(reader);

    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "New team" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add to a team" })).not.toBeInTheDocument();
    // The audit trail is not theirs to read, so its changes are not asked for.
    expect(api.auditRecords).not.toHaveBeenCalled();
  });

  it("PeopleTab_Badges_ShowTeamsAndWarnAboutNoTeam", async () => {
    renderTeams(sessionWith("Admin", adminAccess), "/users");

    const grid = await screen.findByRole("list", { name: "People" });
    await waitFor(() => expect(within(grid).getByRole("button", { name: /Marco Rossi/ })).toHaveTextContent("DBA"));
    expect(within(grid).getByRole("button", { name: /Marco Rossi/ })).toHaveTextContent("Payments");
    expect(within(grid).getByRole("button", { name: /Mei Chen/ })).toHaveTextContent("No team · sees nothing");
    expect(within(grid).getByRole("button", { name: /Priya Raman/ })).not.toHaveTextContent("No team");
    expect(screen.getByRole("button", { name: "+ Add user" })).toBeInTheDocument();
  });
});
