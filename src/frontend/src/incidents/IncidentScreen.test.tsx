import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { Role } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { setDisplayZone } from "../time/zone";
import { IncidentScreen } from "./IncidentScreen";
import { checkoutContext, checkoutSummary, quietDetails } from "./testIncidents";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      incident: vi.fn(),
      incidentContext: vi.fn(),
      incidentSummary: vi.fn(),
      acknowledgeIncident: vi.fn(),
      unacknowledgeIncident: vi.fn(),
      ignoreIncident: vi.fn(),
    },
  };
});

/**
 * The plain incident page at an address.
 *
 * @param path - The address.
 * @param role - Who looks at it.
 */
function renderAt(path: string, role: Role = "Editor") {
  return render(
    <SignedIn
      session={{
        id: "1",
        email: "a@example.com",
        displayName: "Ana",
        role,
        timeZone: "UTC",
        look: { chosen: "forecast", default: "console", mayChoose: true },
      }}
    >
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/incidents/:id" element={<IncidentScreen />} />
        </Routes>
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  setDisplayZone("UTC");
  localStorage.setItem("veyra.view", "advanced");
  vi.mocked(api.incident).mockResolvedValue(quietDetails);
  vi.mocked(api.incidentContext).mockResolvedValue(checkoutContext);
  vi.mocked(api.incidentSummary).mockResolvedValue(checkoutSummary);
});

describe("IncidentScreen (ADR 0064)", () => {
  it("says when a quiet incident resolves", async () => {
    renderAt("/incidents/inc-43");

    expect(await screen.findByText("Quiet since 10:42 · resolves at 10:47")).toBeVisible();
    expect(screen.getByRole("button", { name: "What Quiet means" })).toBeVisible();
  });

  it("asks a message's question at the top and acknowledges through the API", async () => {
    const user = userEvent.setup();
    vi.mocked(api.acknowledgeIncident).mockResolvedValue(quietDetails.incident);

    renderAt("/incidents/inc-43?act=acknowledge");

    const card = await screen.findByRole("region", { name: "Acknowledge INC-43?" });
    await user.click(within(card).getByRole("button", { name: "Acknowledge" }));

    expect(api.acknowledgeIncident).toHaveBeenCalledWith("inc-43");
    expect(await screen.findByText(/^You acknowledged INC-43./)).toBeVisible();
    expect(screen.queryByRole("region", { name: "Acknowledge INC-43?" })).toBeNull();
  });

  it("lists its messages in Advanced, the skipped one as not sent with its reason", async () => {
    renderAt("/incidents/inc-43");

    const messages = await screen.findByRole("region", { name: "Messages" });
    const rows = within(messages)
      .getAllByRole("listitem")
      .map((row) => row.textContent);

    expect(rows).toEqual([
      "10:38Opened message to webhook #ops-incidentsdelivered · 200",
      "10:43Opened message to email On-callNot sent: resolved within the wait.not sent",
    ]);
    expect(messages.closest(".advanced-only")).not.toBeNull();
    expect(screen.getByRole("main")).toHaveAttribute("data-view", "advanced");
  });
});
