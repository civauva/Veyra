import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import { openIncident, quietIncident, resolvedIncident } from "../../../incidents/testIncidents";
import { inSimple } from "../../../test/simpleView";
import { setDisplayZone } from "../../../time/zone";
import { ConsoleIncidents } from "./ConsoleIncidents";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { incidents: vi.fn() } };
});

/** The table's row of an incident, by its key. */
function rowOf(key: string): HTMLElement {
  return screen.getByRole("cell", { name: key }).closest("tr") as HTMLElement;
}

beforeEach(() => {
  setDisplayZone("UTC");
  localStorage.clear();
  vi.mocked(api.incidents).mockResolvedValue({ items: [openIncident, quietIncident, resolvedIncident], next: null });
});

describe("ConsoleIncidents", () => {
  it("ConsoleIncidents_QuietIncident_MarksWhenItResolvesWithWhatQuietMeans", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <ConsoleIncidents />
      </MemoryRouter>,
    );

    await screen.findByRole("link", { name: "pg-01 disk 91% used" });
    const quiet = rowOf("INC-43");
    expect(within(quiet).getByText("Quiet · resolves at 10:47")).toBeVisible();

    await user.click(within(quiet).getByRole("button", { name: "What Quiet means" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/resolves on its own/);

    // An incident with an open alert, and one that resolved, are not quiet.
    expect(within(rowOf("INC-42")).queryByText(/^Quiet/)).not.toBeInTheDocument();
    expect(within(rowOf("INC-39")).queryByText(/^Quiet/)).not.toBeInTheDocument();
  });

  it("ConsoleIncidents_Simple_ShowsAtMostFourFiguresLeavingTheHistoryToAdvanced", async () => {
    localStorage.setItem("veyra.view", "simple");
    const { container } = render(
      <MemoryRouter>
        <ConsoleIncidents />
      </MemoryRouter>,
    );

    await screen.findByRole("link", { name: "pg-01 disk 91% used" });
    const shown = inSimple(container).figures.map((figure) => figure.textContent ?? "");

    expect(shown.length).toBeLessThanOrEqual(4);
    expect(shown.some((words) => words.includes("Last 30 days"))).toBe(false);
    expect(shown.some((words) => words.includes("Time to resolve"))).toBe(false);
  });
});
