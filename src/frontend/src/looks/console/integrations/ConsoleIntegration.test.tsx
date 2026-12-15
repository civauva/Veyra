import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import type { IntegrationDetails } from "../../../api/types";
import { prodDetails } from "../../../integrations/testIntegrations";
import { serverOverview } from "../../../metrics/database/testServerOverview";
import { SignedIn } from "../../../test/signedIn";
import { inSimple } from "../../../test/simpleView";
import { adminAccess, sessionWith } from "../../../users/testAccess";
import { ConsoleIntegration } from "./ConsoleIntegration";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { sqlServerIntegration: vi.fn(), databaseOverview: vi.fn() } };
});

/** Renders the package page for an Admin, in the view given. */
async function renderPage(view: "simple" | "advanced", details: IntegrationDetails = prodDetails) {
  localStorage.setItem("veyra.view", view);
  vi.mocked(api.sqlServerIntegration).mockResolvedValue(details);

  const result = render(
    <SignedIn session={sessionWith("Admin", adminAccess)}>
      <MemoryRouter initialEntries={[`/integrations/sqlserver/${details.integration.id}`]}>
        <Routes>
          <Route path="/integrations/sqlserver/:id" element={<ConsoleIntegration />} />
        </Routes>
      </MemoryRouter>
    </SignedIn>,
  );

  await screen.findByRole("heading", { level: 2, name: /Key SQL Server health/ });
  await screen.findByRole("application", { name: /^CPU/ });

  return result;
}

/** Whether a card, found by its heading, is shown only in Advanced. */
function advancedOnly(name: RegExp | string): boolean {
  return screen.getByRole("heading", { level: 2, name }).closest(".advanced-only") !== null;
}

/** An integration whose Collector stopped, with a failing check and a login that lacks a permission. */
const broken: IntegrationDetails = {
  ...prodDetails,
  package: { ...prodDetails.package, loginLacks: ["VIEW SERVER STATE"] },
  collector: { ...prodDetails.collector, healthy: false },
  checks: prodDetails.checks.map((check, index) => (index === 0 ? { ...check, ok: false } : check)),
};

beforeEach(() => {
  vi.mocked(api.databaseOverview).mockResolvedValue(serverOverview);
});

describe("ConsoleIntegration", () => {
  it("ConsoleIntegration_Simple_ShowsOneChartAndTheStateInASentence", async () => {
    const { container } = await renderPage("simple");
    const shown = inSimple(container);

    expect(shown.charts).toHaveLength(1);
    expect(shown.figures.length).toBeLessThanOrEqual(4);
    expect(screen.getByText(/Read as it should be\./)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "View" })).toBeInTheDocument();
  });

  it("ConsoleIntegration_Simple_MovesSetupInventoryAndActionsToAdvanced", async () => {
    await renderPage("simple");

    for (const name of [
      "Installation",
      "Collector service",
      "Collected metrics",
      "Active checks",
      "Package information",
      "Actions",
      "Next steps",
    ]) {
      expect(advancedOnly(name), name).toBe(true);
    }

    expect(advancedOnly("Configuration validation")).toBe(false);
    expect(screen.getByRole("list", { name: "Modules on" }).closest(".advanced-only")).not.toBeNull();
    expect(screen.getByRole("navigation", { name: "Integration" }).closest(".advanced-only")).not.toBeNull();
  });

  it("ConsoleIntegration_SimpleWithProblems_ListsWhatIsBrokenWithHowToFixIt", async () => {
    await renderPage("simple", broken);

    const needs = screen.getByRole("region", { name: /needs? you$/ });

    expect(needs.closest(".advanced-only")).toBeNull();
    expect(needs).toHaveTextContent("The Collector is not running");
    expect(needs).toHaveTextContent("One check fails: server");
    expect(needs).toHaveTextContent("lacks VIEW SERVER STATE");
    expect(within(needs).getByRole("link", { name: /grants script/ })).toHaveAttribute(
      "href",
      expect.stringContaining("tab=permissions"),
    );
    // The action that fixes a reading stays in Simple, once on the page.
    expect(screen.getAllByRole("button", { name: "Validate now" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Validate now" }).closest(".advanced-only")).toBeNull();
  });

  it("ConsoleIntegration_SimpleWhenAllIsWell_ListsNothingThatNeedsYou", async () => {
    await renderPage("simple");

    expect(screen.queryByRole("region", { name: /needs? you$/ })).not.toBeInTheDocument();
  });

  it("ConsoleIntegration_Advanced_KeepsEveryCardAndChart", async () => {
    const { container } = await renderPage("advanced");

    expect(container.querySelector('[data-view="advanced"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-instrument="time-chart"]')).toHaveLength(3);
    expect(screen.getByRole("heading", { level: 2, name: "Package information" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove integration" })).toBeInTheDocument();
  });
});
