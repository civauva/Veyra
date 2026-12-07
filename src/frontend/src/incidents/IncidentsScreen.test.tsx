import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { setDisplayZone } from "../time/zone";
import { IncidentsScreen } from "./IncidentsScreen";
import { openIncident, quietIncident, resolvedIncident } from "./testIncidents";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { incidents: vi.fn() } };
});

beforeEach(() => {
  setDisplayZone("UTC");
  vi.mocked(api.incidents).mockResolvedValue({ items: [openIncident, quietIncident, resolvedIncident], next: null });
});

describe("IncidentsScreen", () => {
  it("IncidentsScreen_QuietIncident_MarksWhenItResolvesWithWhatQuietMeans", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <IncidentsScreen />
      </MemoryRouter>,
    );

    const quiet = (await screen.findByRole("link", { name: /INC-43/ })).closest("li") as HTMLElement;
    expect(within(quiet).getByText("Quiet · resolves at 10:47")).toBeVisible();

    await user.click(within(quiet).getByRole("button", { name: "What Quiet means" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/resolves on its own/);

    // An incident with an open alert, and one that resolved, are not quiet.
    for (const key of [/INC-42/, /INC-39/]) {
      const row = screen.getByRole("link", { name: key }).closest("li") as HTMLElement;
      expect(within(row).queryByText(/^Quiet/)).not.toBeInTheDocument();
    }
  });
});
