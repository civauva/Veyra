import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { Session, UserDetail } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { shopCatalog } from "../topology/testTopology";
import { accessOf, adminAccess, dbaTeam, marcoAccess, paymentsTeam, sessionWith, teams } from "./testAccess";
import { people, tomDetail } from "./testUsers";
import { PersonAccessScreen } from "./PersonAccessScreen";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      user: vi.fn(),
      userAccess: vi.fn(),
      listTeams: vi.fn(),
      topologyCatalog: vi.fn(),
      setUserTeams: vi.fn(),
    },
  };
});

/** Marco in full, as the effective-access mockup shows him: an Editor in Payments and DBA. */
const marcoDetail: UserDetail = {
  ...tomDetail,
  user: people.find((person) => person.id === "marco") ?? tomDetail.user,
};

function renderPerson(id = "marco", session: Session = sessionWith("Admin", adminAccess)) {
  return render(
    <SignedIn session={session}>
      <MemoryRouter initialEntries={[`/users/people/${id}`]}>
        <Routes>
          <Route path="/users/people/:id" element={<PersonAccessScreen />} />
        </Routes>
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  localStorage.setItem("veyra.view", "advanced");
  vi.mocked(api.user).mockResolvedValue(marcoDetail);
  vi.mocked(api.userAccess).mockResolvedValue(marcoAccess);
  vi.mocked(api.listTeams).mockResolvedValue(teams);
  vi.mocked(api.topologyCatalog).mockResolvedValue(shopCatalog);
  vi.mocked(api.setUserTeams).mockResolvedValue(marcoAccess);
});

describe("PersonAccessScreen", () => {
  it("PersonAccessScreen_EachArea_ShowsTheLevelAndTheTeamsThatGiveIt", async () => {
    renderPerson();

    const card = await screen.findByRole("region", { name: /^Effective access/ });
    const row = (name: string) => within(card).getByRole("row", { name: new RegExp(`^${name}`) });

    expect(card).toHaveTextContent("11 of 16 areas · 3 can edit");
    expect(row("Databases")).toHaveTextContent("EditDBA");
    expect(row("Alerts & incidents")).toHaveTextContent("EditDBAPayments");
    expect(row("Logs")).toHaveTextContent("ViewDBAPayments");
    expect(row("Topology")).toHaveTextContent("ViewPayments");
    expect(row("Data flow")).toHaveTextContent("Noneno team gives it");
    expect(within(card).getByRole("columnheader", { name: "From" })).toHaveClass("advanced-only");
  });

  it("PersonAccessScreen_Header_NamesTheTeamsAndOffersTheChangeToAdmins", async () => {
    const user = userEvent.setup();
    renderPerson();

    const head = await screen.findByRole("region", { name: /Marco Rossi/ });
    expect(within(head).getByRole("link", { name: "DBA" })).toHaveAttribute("href", `/users/teams/${dbaTeam.id}`);
    expect(within(head).getByRole("link", { name: "Payments" })).toHaveAttribute(
      "href",
      `/users/teams/${paymentsTeam.id}`,
    );
    expect(head).toHaveTextContent("Editor");

    await user.click(within(head).getByRole("button", { name: "Change teams" }));
    const dialog = screen.getByRole("dialog", { name: "Marco's teams" });
    expect(within(dialog).getByRole("checkbox", { name: /^DBA/ })).toBeChecked();
    await user.click(within(dialog).getByRole("checkbox", { name: /^DBA/ }));
    await user.click(within(dialog).getByRole("button", { name: "Save teams" }));

    await waitFor(() => expect(api.setUserTeams).toHaveBeenCalledWith("marco", [paymentsTeam.id]));
    await waitFor(() => expect(api.userAccess).toHaveBeenCalledTimes(2));
  });

  it("PersonAccessScreen_Scope_SaysWhichTeamGivesEachEnvironmentBlockAndSensitiveKind", async () => {
    renderPerson();

    const scope = await screen.findByRole("region", { name: "Scope" });
    expect(scope).toHaveTextContent("productionDBA, Payments");
    expect(scope).toHaveTextContent("Everything else does not exist for Marco.");

    // The server enforces blocks and sensitive data (VEY-134 part 3), so both show with the teams that give them.
    expect(scope).toHaveTextContent("sql-01 · hostDBA, Payments");
    expect(screen.getByRole("region", { name: "Sensitive data" })).toHaveTextContent("SQL statement textShownfrom DBA");
    expect(screen.getByText(/Teams add up: Marco gets the most any of their teams allows/)).toBeInTheDocument();
    expect(screen.getByText(/follow the single sign-on groups sg-veyra-dba and sg-veyra-payments/)).toBeInTheDocument();
  });

  it("PersonAccessScreen_PersonInNoTeam_SaysTheySeeNothing", async () => {
    vi.mocked(api.user).mockResolvedValue({
      ...tomDetail,
      user: people.find((one) => one.id === "mei") ?? tomDetail.user,
    });
    vi.mocked(api.userAccess).mockResolvedValue(accessOf("mei", "Viewer"));
    renderPerson("mei");

    expect(await screen.findByText("In no team: Mei sees nothing until added to one.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /^Effective access/ })).toHaveTextContent("0 of 16 areas · 0 can edit");
  });

  it("PersonAccessScreen_ReaderWhoIsNotAnAdmin_CannotChangeTeams", async () => {
    renderPerson("marco", sessionWith("Viewer", { ...accessOf("ana", "Viewer").access, areas: { users: "view" } }));

    expect(await screen.findByRole("region", { name: /^Effective access/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change teams" })).not.toBeInTheDocument();
  });
});

describe("View as (ADR 0047)", () => {
  it("PersonAccessScreen_ViewAs_StartsThePreviewAndOpensTheHome", async () => {
    const viewAs = vi.fn(() => Promise.resolve());
    const user = userEvent.setup();
    render(
      <SignedIn session={sessionWith("Admin", adminAccess)} actions={{ viewAs }}>
        <MemoryRouter initialEntries={["/users/people/marco"]}>
          <Routes>
            <Route path="/users/people/:id" element={<PersonAccessScreen />} />
            <Route path="/" element={<p>Home</p>} />
          </Routes>
        </MemoryRouter>
      </SignedIn>,
    );

    await user.click(await screen.findByRole("button", { name: "View as Marco" }));

    expect(viewAs).toHaveBeenCalledWith("marco");
    expect(await screen.findByText("Home")).toBeInTheDocument();
  });

  it("PersonAccessScreen_Yourself_HasNoViewAs", async () => {
    vi.mocked(api.user).mockResolvedValue({ ...tomDetail, user: people[0] ?? tomDetail.user });
    renderPerson("dana");

    expect(await screen.findByRole("button", { name: "Change teams" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^View as/ })).not.toBeInTheDocument();
  });

  it("PersonAccessScreen_DuringAPreview_ShowsNoChangeOrViewAs", async () => {
    const preview = { ...sessionWith("Admin", adminAccess), previewBy: { id: "priya", displayName: "Priya Raman" } };
    renderPerson("marco", preview);

    expect(await screen.findByRole("region", { name: /^Effective access/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change teams" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^View as/ })).not.toBeInTheDocument();
  });
});
