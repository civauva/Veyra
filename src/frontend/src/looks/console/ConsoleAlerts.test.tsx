import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { historyItems, historySummary } from "../../alerts/testAlertHistory";
import type * as client from "../../api/client";
import { api } from "../../api/client";
import { setDisplayZone } from "../../time/zone";
import { expectNoDeadMarks } from "../../ui/instruments";
import { ConsoleAlerts } from "./ConsoleAlerts";

vi.mock("../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: { alerts: vi.fn(), alertSummary: vi.fn(), logRules: vi.fn().mockResolvedValue({ rules: [], limit: 200 }) },
  };
});

/** The address the router is at, for a test to read after a mark or a chip changes it. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}`}</p>;
}

/** The screen at an address, outside a shell, as the Alerts route draws it. */
function renderAt(address: string) {
  return render(
    <MemoryRouter initialEntries={[address]}>
      <Routes>
        <Route
          path="/alerts"
          element={
            <>
              <ConsoleAlerts />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  setDisplayZone("UTC");
  localStorage.setItem("veyra.view", "advanced");
  vi.mocked(api.alerts).mockReset();
  vi.mocked(api.alerts).mockResolvedValue({ items: historyItems, next: null });
  vi.mocked(api.alertSummary).mockResolvedValue(historySummary);
});

describe("ConsoleAlerts on the instruments (ADR 0058)", () => {
  it("ConsoleAlerts_DayBar_ListsThatDaysAlerts", async () => {
    const { container } = renderAt("/alerts?state=open");

    const days = await screen.findByRole("group", { name: /Alerts per day, last 30 days: bars/ });
    const today = within(days).getAllByRole("link").at(-1);
    expect(today).toHaveAttribute("href", "/alerts?state=open&day=2026-11-10");
    expect(today).toHaveAccessibleName(/Click to list that day's alerts$/);
    expectNoDeadMarks(container);
  });

  it("ConsoleAlerts_DayPicked_AsksTheServerForThatDayAndAChipClearsIt", async () => {
    renderAt("/alerts?day=2026-11-10");

    await waitFor(() =>
      expect(api.alerts).toHaveBeenCalledWith(expect.objectContaining({ day: "2026-11-10" }), null, expect.anything()),
    );
    expect(await screen.findByRole("heading", { name: "Alerts of the day" })).toBeInTheDocument();

    const clear = screen.getAllByRole("button", { name: /^Clear the pick Tue, Nov 10/ })[0];
    fireEvent.click(clear as HTMLElement);

    await waitFor(() => expect(screen.getByTestId("address")).toHaveTextContent(/^\/alerts$/));
    expect(api.alerts).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ day: expect.anything() }),
      null,
      expect.anything(),
    );
  });

  it("ConsoleAlerts_Rows_OpenTheAlertAndTheThingAndTheRule", async () => {
    renderAt("/alerts");

    const list = await screen.findByRole("region", { name: "Alert list" });
    const table = await within(list).findByRole("table", { name: "Alerts" });
    expect(within(table).getByRole("link", { name: /^payments-gateway logs 21\.6% errors/ })).toHaveAttribute(
      "href",
      `/alerts/${historyItems[0]?.id ?? ""}`,
    );
    expect(within(table).getAllByRole("link", { name: "web-01 · /" })[0]).toHaveAttribute("href", "/hosts/web-01");
    expect(within(table).getAllByRole("link", { name: "Disk filling" })[0]).toHaveAttribute(
      "href",
      "/alerts/rules/disk-filling",
    );
    expectNoDeadMarks(list);

    const rules = screen.getByRole("region", { name: "Built-in rules" });
    expect(within(rules).getByRole("link", { name: /^Error rate/ })).toHaveAttribute(
      "href",
      "/alerts/rules/error-rate",
    );
    expectNoDeadMarks(rules);
  });

  it("ConsoleAlerts_Simple_AsksTheServerForTheNewestFive", async () => {
    localStorage.setItem("veyra.view", "simple");
    renderAt("/alerts");

    await waitFor(() =>
      expect(api.alerts).toHaveBeenCalledWith(expect.objectContaining({ limit: 5 }), null, expect.anything()),
    );
    expect(screen.queryByRole("region", { name: "Built-in rules" })).not.toBeInTheDocument();
  });

  it("ConsoleAlerts_FigureWithADayPicked_ClearsTheDaySoTheListIsWhatItCounts", async () => {
    renderAt("/alerts?day=2026-11-10");
    await waitFor(() =>
      expect(api.alerts).toHaveBeenCalledWith(expect.objectContaining({ day: "2026-11-10" }), null, expect.anything()),
    );

    const figures = await screen.findByRole("region", { name: "Figures" });
    fireEvent.click(within(figures).getByRole("button", { name: "Resolved" }));

    await waitFor(() => expect(screen.getByTestId("address")).toHaveTextContent(/^\/alerts\?state=resolved$/));
    expect(vi.mocked(api.alerts).mock.lastCall?.[0]).not.toHaveProperty("day");
  });

  it("ConsoleAlerts_Simple_PagesNoFurtherAndOffersTheAdvancedView", async () => {
    localStorage.setItem("veyra.view", "simple");
    vi.mocked(api.alerts).mockResolvedValue({ items: historyItems.slice(0, 5), next: "page-2" });
    renderAt("/alerts");

    const more = await screen.findByRole("button", { name: "All of them in the Advanced view" });
    expect(screen.queryByRole("button", { name: "Show older alerts" })).not.toBeInTheDocument();

    fireEvent.click(more);

    expect(await screen.findByRole("button", { name: "Show older alerts" })).toBeInTheDocument();
  });
});
