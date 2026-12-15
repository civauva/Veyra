import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { SessionProvider } from "../session/SessionProvider";
import { historyItems, historySummary } from "./testAlertHistory";
import { RuleScreen } from "./RuleScreen";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      setupStatus: vi.fn(),
      currentSession: vi.fn(),
      alerts: vi.fn(),
      alertSummary: vi.fn(),
      alertIgnores: vi.fn(),
    },
  };
});

function renderAt(path: string) {
  return render(
    <SessionProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/alerts/rules/:rule" element={<RuleScreen />} />
        </Routes>
      </MemoryRouter>
    </SessionProvider>,
  );
}

beforeEach(() => {
  vi.mocked(api.setupStatus).mockResolvedValue({ required: false });
  vi.mocked(api.currentSession).mockResolvedValue({
    id: "1",
    email: "admin@example.com",
    displayName: "Ana Admin",
    role: "Admin",
    timeZone: null,
    look: { chosen: null, default: "console", mayChoose: true },
  });
  vi.mocked(api.alertSummary).mockResolvedValue(historySummary);
  vi.mocked(api.alertIgnores).mockResolvedValue([]);
  vi.mocked(api.alerts).mockResolvedValue({ items: historyItems.slice(0, 1), next: null });
});

describe("RuleScreen", () => {
  it("RuleScreen_SubjectGiven_ExplainsTheRuleAndHowToFixItForThatSubject", async () => {
    renderAt("/alerts/rules/error-rate?kind=service&name=payments-gateway");

    expect(await screen.findByRole("heading", { level: 1, name: "Error rate" })).toBeVisible();
    expect(screen.getByRole("link", { name: "payments-gateway" })).toHaveAttribute(
      "href",
      "/services/payments-gateway",
    );
    expect(screen.getByRole("heading", { name: "What it means" })).toBeVisible();
    const fix = screen.getByRole("region", { name: /How to fix/ });
    expect(within(fix).getAllByRole("listitem").length).toBeGreaterThan(0);
    expect(await screen.findByText("5%")).toBeVisible();
    // The count is of 30 days, so its alerts open over the same 30 days, whatever range was chosen before.
    expect(screen.getByRole("link", { name: "14" })).toHaveAttribute("href", "/alerts?rule=error-rate&range=30d");
    // Settings opens at just this rule, where its levels change (VEY-235).
    expect(await screen.findByRole("link", { name: /Change when it warns/ })).toHaveAttribute(
      "href",
      "/settings?section=Rules&rule=error-rate",
    );
  });

  it("RuleScreen_SubjectGiven_AsksForItsOpenAlertsOfTheRule", async () => {
    renderAt("/alerts/rules/error-rate?kind=service&name=payments-gateway");

    await waitFor(() =>
      expect(api.alerts).toHaveBeenCalledWith(
        expect.objectContaining({ state: "open", rules: ["error-rate"], kind: "service", block: "payments-gateway" }),
        null,
        expect.anything(),
      ),
    );
    const open = await screen.findByRole("region", { name: "Open alerts of payments-gateway" });
    // Each open alert opens at its own fix.
    expect(within(open).getByRole("link").getAttribute("href")).toMatch(/^\/alerts\/[^/]+#fix$/);
  });

  it("RuleScreen_FailedJob_ExplainsTheRuleForThatJobAndAsksForItsOpenAlerts", async () => {
    renderAt("/alerts/rules/job-failed?kind=service&name=CustomerSync&part=Nightly%20sync");

    expect(await screen.findByRole("heading", { level: 1, name: "Failed job" })).toBeVisible();
    expect(screen.getByRole("link", { name: "CustomerSync · Nightly sync" })).toBeVisible();
    expect(screen.getByText(/Nightly sync of CustomerSync failed/)).toBeVisible();
    await waitFor(() =>
      expect(api.alerts).toHaveBeenCalledWith(
        expect.objectContaining({
          rules: ["job-failed"],
          kind: "service",
          block: "CustomerSync",
          part: "Nightly sync",
        }),
        null,
        expect.anything(),
      ),
    );
  });

  it("RuleScreen_Simple_LeavesTheIgnoredListToAdvancedAndOffersTheViewToggle", async () => {
    localStorage.setItem("veyra.view", "simple");
    vi.mocked(api.alertIgnores).mockResolvedValue([
      {
        id: "i1",
        rule: "error-rate",
        kind: "service",
        name: "payments-gateway",
        part: null,
        until: null,
        at: "2026-11-27T10:00:00Z",
        by: "Ana",
      },
    ]);
    const { container } = renderAt("/alerts/rules/error-rate?kind=service&name=payments-gateway");

    const ignored = await screen.findByRole("heading", { name: /^Ignored/ });

    expect(container.querySelector("[data-view='simple']")).not.toBeNull();
    expect(ignored.closest(".advanced-only")).not.toBeNull();
    expect(screen.getByRole("region", { name: /How to fix/ }).closest(".advanced-only")).toBeNull();
    expect(screen.getByRole("group", { name: "View" })).toBeInTheDocument();
    localStorage.removeItem("veyra.view");
  });

  it("RuleScreen_UnknownRule_SaysSo", async () => {
    renderAt("/alerts/rules/no-such-rule");

    expect(await screen.findByText("Veyra has no rule by that name.")).toBeVisible();
  });
});
