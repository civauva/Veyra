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
  });

  it("ConsoleAlerts_Rules_ShowEachRuleAsACardWithItsCountAndLevels", async () => {
    renderAt("/alerts");

    const rules = await screen.findByRole("region", { name: "Built-in rules" });
    const cards = within(rules).getAllByRole("link");
    // The busiest rule first.
    expect(cards.map((card) => card.getAttribute("href"))).toEqual([
      "/alerts/rules/error-rate",
      "/alerts/rules/latency-p95",
      "/alerts/rules/disk-filling",
      "/alerts/rules/disk-space",
    ]);

    const errorRate = cards[0] as HTMLElement;
    expect(errorRate).toHaveAccessibleName(/^Error rate, 14 alerts/);
    expect(within(errorRate).getByText("Warning")).toBeInTheDocument();
    expect(within(errorRate).getByText("1%")).toBeInTheDocument();
    expect(within(errorRate).getByText("5%")).toBeInTheDocument();
    expect(within(errorRate).queryByText("Advice")).not.toBeInTheDocument();

    // Disk filling grows worse as its days fall: its scale still runs from fine to critical.
    const filling = cards[2] as HTMLElement;
    expect([...filling.querySelectorAll("[data-level]")].map((step) => step.getAttribute("data-level"))).toEqual([
      "fine",
      "advice",
      "warning",
      "critical",
    ]);
    // The card writes the days alone, to fit its step; its accessible name says "within" in full.
    expect(within(filling).getByText("14 days")).toBeInTheDocument();
    expect(filling).toHaveAccessibleName(/Advice within 14 days/);
  });

  it("ConsoleAlerts_RuleScale_DrawsEachStepAsWideAsTheValuesItSpans", async () => {
    renderAt("/alerts");

    const rules = await screen.findByRole("region", { name: "Built-in rules" });
    const bar = (href: string) =>
      (
        within(rules)
          .getAllByRole("link")
          .find((card) => card.getAttribute("href") === href)
          ?.querySelector(".cn-rule-bar") as HTMLElement | null
      )?.style.gridTemplateColumns;

    // Error rate: fine to 1%, warning to 5%, and critical as far again past it, to 9%.
    expect(bar("/alerts/rules/error-rate")).toBe("11.1fr 44.4fr 44.4fr");
    // Disk space: a share stops at 100%, so critical spans 95% to 100%.
    expect(bar("/alerts/rules/disk-space")).toBe("90fr 5fr 5fr");
    // Disk filling falls toward none: 25 days down to 14, to 3, to 1, and to 0.
    expect(bar("/alerts/rules/disk-filling")).toBe("44fr 44fr 8fr 4fr");
  });

  it("ConsoleAlerts_Rules_StressOpenAlertsKeepPastOnesAndFadeQuietOnes", async () => {
    // Disk filling has a warning open now; latency only had alerts earlier; disk space had none (VEY-235).
    vi.mocked(api.alertSummary).mockResolvedValue({
      ...historySummary,
      rules: historySummary.rules.map((rule) =>
        rule.rule === "disk-filling"
          ? { ...rule, count: 2, open: 1, openCritical: 0, openWarning: 1 }
          : rule.rule === "disk-space"
            ? { ...rule, count: 0 }
            : rule,
      ),
    });
    renderAt("/alerts");

    const rules = await screen.findByRole("region", { name: "Built-in rules" });
    const cards = within(rules).getAllByRole("link");
    // What is open now comes first, then the busiest, then the quiet.
    expect(cards.map((card) => card.getAttribute("href"))).toEqual([
      "/alerts/rules/disk-filling",
      "/alerts/rules/error-rate",
      "/alerts/rules/latency-p95",
      "/alerts/rules/disk-space",
    ]);
    expect(cards.map((card) => card.getAttribute("data-state"))).toEqual(["open", "past", "past", "quiet"]);
    expect(cards[0]).toHaveAttribute("data-tone", "warning");
    expect(cards[0]).toHaveAccessibleName(/1 open now/);
    expect(within(cards[0] as HTMLElement).getByText("1 open")).toBeVisible();
  });

  it("ConsoleAlerts_RuleOff_SaysSoOnItsCard", async () => {
    vi.mocked(api.alertSummary).mockResolvedValue({
      ...historySummary,
      rules: historySummary.rules.map((rule) => (rule.rule === "disk-space" ? { ...rule, enabled: false } : rule)),
    });
    renderAt("/alerts");

    const rules = await screen.findByRole("region", { name: "Built-in rules" });
    const off = within(rules).getByRole("link", { name: /^Disk space/ });
    expect(off).toHaveAccessibleName(/off/);
    expect(off.querySelector("[data-level]")).toBeNull();
  });

  it("ConsoleAlerts_Rows_MarkTheLevelAsTheOtherListsOfAlertsDo", async () => {
    renderAt("/alerts");

    const list = await screen.findByRole("region", { name: "Alert list" });
    const level = (await within(list).findAllByRole("link", { name: "Critical" }))[0] as HTMLElement;
    expect(level.querySelector(".level-mark.bad")).not.toBeNull();
  });

  it("ConsoleAlerts_Simple_LeavesNoColumnForTheRules", async () => {
    localStorage.setItem("veyra.view", "simple");
    const { container } = renderAt("/alerts");

    await screen.findByRole("region", { name: "Alert list" });
    expect(container.querySelector(".cn-columns")).toBeNull();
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
