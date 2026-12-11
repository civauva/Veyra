import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import type { Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { shopCatalog } from "../topology/testTopology";
import { accessOf, adminAccess, everyoneId, paymentsTeam, sessionWith, teams } from "./testAccess";
import { userList } from "./testUsers";
import { TeamScreen } from "./TeamScreen";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      listTeams: vi.fn(),
      listUsers: vi.fn(),
      topologyCatalog: vi.fn(),
      homeEnvironments: vi.fn(),
      auditRecords: vi.fn(),
      createTeam: vi.fn(),
      updateTeam: vi.fn(),
      deleteTeam: vi.fn(),
      userAccess: vi.fn(),
      setUserTeams: vi.fn(),
      resourceServices: vi.fn(),
      resourceHosts: vi.fn(),
      resourceDatabases: vi.fn(),
    },
  };
});

/** Where the screen went, for checks after a save or a delete. */
function Where() {
  const location = useLocation();

  return <output aria-label="Address">{`${location.pathname}${location.search}`}</output>;
}

function renderTeam(id: string, session: Session = sessionWith("Admin", adminAccess)) {
  return render(
    <SignedIn session={session}>
      <MemoryRouter initialEntries={[`/users/teams/${id}`]}>
        <Routes>
          <Route path="/users/teams/:id" element={<TeamScreen />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  localStorage.setItem("veyra.view", "advanced");
  vi.mocked(api.listTeams).mockResolvedValue(teams);
  vi.mocked(api.listUsers).mockResolvedValue(userList);
  vi.mocked(api.topologyCatalog).mockResolvedValue(shopCatalog);
  vi.mocked(api.homeEnvironments).mockResolvedValue({
    all: { condition: "Clear" },
    environments: [
      { name: "production", condition: "Clear", errorRatio: 0 },
      { name: "staging", condition: "Clear", errorRatio: 0 },
    ],
  });
  vi.mocked(api.auditRecords).mockResolvedValue({ records: [], next: null, check: null });
  vi.mocked(api.updateTeam).mockImplementation((id, request) => Promise.resolve({ ...paymentsTeam, ...request, id }));
  vi.mocked(api.userAccess).mockImplementation((id) => Promise.resolve(accessOf(id, "Editor")));
  vi.mocked(api.setUserTeams).mockImplementation((id) => Promise.resolve(accessOf(id, "Editor")));
});

describe("TeamScreen", () => {
  it("TeamScreen_Areas_OfferNoneViewEditAndOnlyNoneViewWhereOnlyAdminsChange", async () => {
    renderTeam(paymentsTeam.id);

    const areas = await screen.findByRole("region", { name: /^Areas/ });
    const groups = within(areas).getAllByRole("radiogroup");

    expect(groups).toHaveLength(16);
    expect(within(areas).getByRole("radiogroup", { name: "Databases" })).toHaveTextContent("NoneViewEdit");
    // Teams design their own topology maps (ADR 0078); the observed dependency map stays for Admins to change.
    expect(within(areas).getByRole("radiogroup", { name: "Topology maps" })).toHaveTextContent("NoneViewEdit");
    expect(
      within(within(areas).getByRole("radiogroup", { name: "Alerts & incidents" })).getByRole("radio", {
        name: "Edit",
      }),
    ).toBeChecked();

    for (const name of ["Dependency map", "Data flow", "Integrations", "Settings", "Users", "Audit trail"]) {
      const group = within(areas).getByRole("radiogroup", { name });

      expect(within(group).queryByRole("radio", { name: "Edit" })).not.toBeInTheDocument();
      expect(within(group).getAllByRole("radio")).toHaveLength(2);
    }

    expect(within(areas).getAllByText("only Admins change this")).toHaveLength(6);
    expect(areas).toHaveTextContent("11 of 16 · 1 can edit");
  });

  it("TeamScreen_ChangingAnArea_ShowsTheUnsavedBarAndSavesTheTeam", async () => {
    const user = userEvent.setup();
    renderTeam(paymentsTeam.id);

    const databases = await screen.findByRole("radiogroup", { name: "Databases" });
    expect(screen.queryByRole("region", { name: /unsaved/ })).not.toBeInTheDocument();

    await user.click(within(databases).getByRole("radio", { name: "Edit" }));

    const bar = screen.getByRole("region", { name: "1 unsaved change" });
    expect(bar).toHaveTextContent("Databases: Edit");
    expect(screen.getByText("was View")).toBeInTheDocument();
    expect(screen.getByText("Saved changes are recorded in the audit trail.")).toBeInTheDocument();

    await user.click(within(bar).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(api.updateTeam).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.updateTeam).mock.calls[0]?.[0]).toBe(paymentsTeam.id);
    expect(vi.mocked(api.updateTeam).mock.calls[0]?.[1]).toMatchObject({
      name: "Payments",
      areas: { databases: "edit", alerts: "edit", topology: "view" },
      environments: ["production"],
      singleSignOnGroup: "sg-veyra-payments",
    });
    // The blocks and sensitive data are not shown until the server enforces them, so they go back as loaded.
    expect(vi.mocked(api.updateTeam).mock.calls[0]?.[1]).toMatchObject({
      blocks: paymentsTeam.blocks,
      showSqlText: false,
      showLogBodies: true,
      showRequestDetails: false,
    });
    expect(api.setUserTeams).not.toHaveBeenCalled();
  });

  it("TeamScreen_Cancel_PutsEverythingBack", async () => {
    const user = userEvent.setup();
    renderTeam(paymentsTeam.id);

    await user.click(
      within(await screen.findByRole("radiogroup", { name: "Logs" })).getByRole("radio", { name: "None" }),
    );
    await user.click(screen.getByRole("switch", { name: "Keep to the Simple view" }));
    expect(screen.getByRole("region", { name: "2 unsaved changes" })).toHaveTextContent(
      "Logs: None · Simple view only",
    );

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("region", { name: /unsaved/ })).not.toBeInTheDocument();
    expect(within(screen.getByRole("radiogroup", { name: "Logs" })).getByRole("radio", { name: "View" })).toBeChecked();
  });

  it("TeamScreen_AddingAndRemovingMembers_PutsEachPersonInTheirTeams", async () => {
    const user = userEvent.setup();
    renderTeam(paymentsTeam.id);

    const members = await screen.findByRole("region", { name: /^Members/ });
    await user.click(within(members).getByRole("button", { name: "Add people" }));
    await user.click(within(members).getByRole("button", { name: /Lena Hoffmann/ }));
    await user.click(within(members).getByRole("button", { name: "Remove Tom Okafor" }));

    expect(within(members).getByText("new")).toBeInTheDocument();
    const bar = screen.getByRole("region", { name: "2 unsaved changes" });
    expect(bar).toHaveTextContent("Lena added · Tom removed");

    await user.click(within(bar).getByRole("button", { name: "Save" }));

    // Members only: the team itself is not written, and each person keeps their other teams.
    await waitFor(() => expect(api.setUserTeams).toHaveBeenCalledTimes(2));
    expect(api.updateTeam).not.toHaveBeenCalled();
    expect(api.setUserTeams).toHaveBeenCalledWith("lena", [everyoneId, paymentsTeam.id]);
    expect(api.setUserTeams).toHaveBeenCalledWith("tom", []);
  });

  it("TeamScreen_ServerRefuses_ShowsTheProblemInline", async () => {
    vi.mocked(api.updateTeam).mockRejectedValue(
      new ApiError(400, "Another team has this name or single sign-on group."),
    );
    const user = userEvent.setup();
    renderTeam(paymentsTeam.id);

    const name = await screen.findByRole("textbox", { name: "Team name" });
    await user.clear(name);
    await user.type(name, "DBA");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Another team has this name or single sign-on group.");
    expect(screen.getByRole("region", { name: "1 unsaved change" })).toBeInTheDocument();
  });

  it("TeamScreen_BuiltInTeam_HasNoDelete", async () => {
    renderTeam(everyoneId);

    expect(await screen.findByRole("textbox", { name: "Team name" })).toHaveValue("Everyone (today's access)");
    expect(screen.getByText("Built-in team")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete team" })).not.toBeInTheDocument();
  });

  it("TeamScreen_Delete_AsksThenDeletesAndGoesBackToTheTeams", async () => {
    vi.mocked(api.deleteTeam).mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderTeam(paymentsTeam.id);

    await user.click(await screen.findByRole("button", { name: "Delete team" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));

    expect(api.deleteTeam).toHaveBeenCalledWith(paymentsTeam.id);
    expect(await screen.findByRole("status", { name: "Address" })).toHaveTextContent("/users?section=teams");
  });

  it("TeamScreen_New_MakesTheTeamThenItsMembers", async () => {
    vi.mocked(api.createTeam).mockImplementation((request) =>
      Promise.resolve({ ...paymentsTeam, ...request, id: "team-new", members: [] }),
    );
    const user = userEvent.setup();
    renderTeam("new");

    await user.type(await screen.findByRole("textbox", { name: "Team name" }), "Night shift");
    await user.click(within(screen.getByRole("radiogroup", { name: "Logs" })).getByRole("radio", { name: "View" }));
    await user.click(screen.getByRole("button", { name: "Add people" }));
    await user.click(screen.getByRole("button", { name: /Mei Chen/ }));
    expect(screen.getByRole("region", { name: "Not saved yet" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(api.setUserTeams).toHaveBeenCalledWith("mei", ["team-new"]));
    expect(vi.mocked(api.createTeam).mock.calls[0]?.[0]).toMatchObject({
      name: "Night shift",
      areas: { logs: "view", overview: "none" },
      environments: null,
      blocks: null,
      // Every sensitive kind shown, so enforcing it later changes nothing for a team made now.
      showSqlText: true,
      showLogBodies: true,
      showRequestDetails: true,
    });
  });

  it("TeamScreen_NotAnAdmin_ReadsTheTeamOnly", async () => {
    const reader = sessionWith("Editor", { ...accessOf("tom", "Editor").access, areas: { users: "view" } });
    renderTeam(paymentsTeam.id, reader);

    expect(await screen.findByRole("heading", { level: 1, name: "Payments" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Team name" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add people" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete team" })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("radiogroup", { name: "Logs" })).getByRole("radio", { name: "View" }),
    ).toBeDisabled();
    expect(
      screen.getByText("Only Admins change teams. Every change is recorded in the audit trail."),
    ).toBeInTheDocument();
  });

  it("TeamScreen_Scope_TurnsEnvironmentsOnAndOffAndOffersBlocksAndSensitiveData", async () => {
    const user = userEvent.setup();
    renderTeam(paymentsTeam.id);

    const environments = await screen.findByRole("group", { name: "Environments" });
    await waitFor(() => expect(within(environments).getByRole("button", { name: "staging" })).toBeInTheDocument());
    expect(within(environments).getByRole("button", { name: "production" })).toHaveAttribute("aria-pressed", "true");

    await user.click(within(environments).getByRole("button", { name: "staging" }));

    expect(screen.getByRole("region", { name: "1 unsaved change" })).toHaveTextContent("Environments");

    // The server enforces blocks and sensitive data (VEY-134 part 3), so the editor offers and shows them.
    expect(screen.getByRole("list", { name: "Systems and blocks" })).toHaveTextContent("Billing system");
    expect(screen.getByText("New blocks in these systems join automatically.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Sensitive data" })).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Show SQL statement text/ })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("switch", { name: /Show log message bodies/ })).toHaveAttribute("aria-checked", "true");

    const sees = screen.getByRole("region", { name: /^What Payments sees/ });
    expect(sees).toHaveTextContent("2 environments");
    expect(sees).toHaveTextContent(/blocks/);
    expect(sees).toHaveTextContent("1 of 3 sensitive kinds");
  });
});
