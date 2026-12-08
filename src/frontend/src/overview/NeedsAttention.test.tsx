import { render, screen, within } from "@testing-library/react";
import { createRef } from "react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { checkoutHomeAlerts, checkoutSummary } from "../incidents/testIncidents";
import { SignedIn } from "../test/signedIn";
import { adminAccess, sessionWith } from "../users/testAccess";
import { alertTarget, needsLines } from "./needsLines";
import { Figures, NeedsAttention } from "./OverviewTiles";
import { overview } from "./testOverview";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { incidentSummary: vi.fn() } };
});

beforeEach(() => {
  vi.mocked(api.incidentSummary).mockResolvedValue(checkoutSummary);
});

/** Needs attention with the alerts during INC-51. */
function renderNeeds() {
  return render(
    <MemoryRouter initialEntries={["/?range=1h"]}>
      <SignedIn session={sessionWith("Admin", adminAccess)}>
        <NeedsAttention alerts={checkoutHomeAlerts} shownAtMost={5} bodyRef={createRef()} />
      </SignedIn>
    </MemoryRouter>,
  );
}

describe("NeedsAttention", () => {
  it("NeedsAttention_AlertsOfOneIncident_AreOneLineThatOpensTheIncidentWithItsThings", async () => {
    renderNeeds();

    const lines = screen.getAllByRole("listitem");

    expect(lines).toHaveLength(2);

    const incident = await within(lines[0] as HTMLElement).findByRole("link", { name: /orders-api answers slowly/ });

    expect(incident).toHaveAttribute("href", "/incidents/inc-51?range=1h");
    expect(incident).toHaveTextContent("incident · 3 things, one likely cause: sql-01 · blocking");

    const things = within(lines[0] as HTMLElement).getByLabelText("In the incident");

    expect(
      within(things)
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      ["sql-01", "/incidents/inc-51/database/microsoft.sql_server%20sql-01?range=1h"],
      ["orders-api", "/incidents/inc-51/service/orders-api?range=1h"],
      ["billing-api", "/incidents/inc-51/service/billing-api?range=1h"],
    ]);
  });

  it("NeedsAttention_EveryLine_StartsWithItsLevelMarkHoldingItsNumber", () => {
    renderNeeds();

    // One look for every list of open alerts (VEY-218): the mark holds the number the bell counts.
    for (const [index, line] of screen.getAllByRole("listitem").entries()) {
      const mark = line.querySelector(".level-mark");

      expect(mark, `line ${index + 1}`).not.toBeNull();
      expect(mark?.querySelector("[aria-hidden]")?.textContent).toMatch(/^\d+$/);
    }
  });

  it("NeedsAttention_AlertOutsideAnIncident_OpensTheThingItIsAbout", () => {
    renderNeeds();

    const line = screen.getAllByRole("listitem")[1] as HTMLElement;

    expect(within(line).getByRole("link", { name: /payments-gateway/ })).toHaveAttribute(
      "href",
      "/services/payments-gateway?environment=production&range=1h",
    );
  });
});

describe("Figures", () => {
  it("Figures_RedFigureWithoutAThing_OpensItsList", () => {
    const figures = overview.figures as NonNullable<typeof overview.figures>;

    render(
      <MemoryRouter>
        <SignedIn session={sessionWith("Admin", adminAccess)}>
          <Figures
            overview={{ ...overview, figures: { ...figures, openAlerts: { ...figures.openAlerts, thing: null } } }}
          />
        </SignedIn>
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "Open alerts" })).toHaveAttribute("href", "/alerts");
  });
});

describe("needsLines", () => {
  it("needsLines_IncidentOfSeveralAlerts_TakesThePlaceOfItsWorst", () => {
    const lines = needsLines(checkoutHomeAlerts, true);

    expect(lines.map((line) => (line.kind === "incident" ? `incident ${line.alerts.length}` : line.alert.id))).toEqual([
      "incident 3",
      "alert-payments",
    ]);
  });

  it("needsLines_PersonWhoMayNotOpenIncidents_KeepsEveryAlertOnItsOwnLine", () => {
    expect(needsLines(checkoutHomeAlerts, false)).toHaveLength(4);
  });

  it("needsLines_IncidentOfOneAlert_ReadsAsThatAlert", () => {
    const [first] = checkoutHomeAlerts;

    expect(needsLines(first ? [first] : [], true)).toEqual([{ kind: "alert", alert: first }]);
  });

  it("alertTarget_ServiceOfAnEnvironment_OpensItsPageInThatEnvironment", () => {
    const alert = checkoutHomeAlerts[2] as (typeof checkoutHomeAlerts)[number];

    expect(alertTarget({ ...alert, thing: "service:staging:payments-gateway" })).toBe(
      "/services/payments-gateway?environment=staging",
    );
  });

  it("alertTarget_ThingUnknown_OpensTheAlert", () => {
    expect(alertTarget({ ...(checkoutHomeAlerts[2] as (typeof checkoutHomeAlerts)[number]), thing: null })).toBe(
      "/alerts/alert-payments",
    );
  });
});
