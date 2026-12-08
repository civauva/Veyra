import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";

import type { AlertListItem } from "../api/types";
import { BlockPage } from "./BlockPage";
import { sqlProdBackupAlert, sqlProdHeadBlockerAlert } from "./database/testDatabase";

/** The block name of the test server. */
const server = "microsoft.sql_server sql-prod-01";

/** A service's alerts: one about its routes, one about its runtime, which belongs to Now. */
const routeAlert: AlertListItem = {
  ...sqlProdBackupAlert,
  id: "route-alert",
  rule: "latency-p95",
  block: { kind: "service", name: "orders", part: null, id: "service:production/orders" },
  severity: "Critical",
  area: null,
  pageArea: "routes",
};
const nowAlert: AlertListItem = {
  ...routeAlert,
  id: "now-alert",
  rule: "error-rate",
  severity: "Warning",
  pageArea: "now",
};

/**
 * Renders a page's content as the screens do: the header first, then what needs you, then the content.
 *
 * @param alerts - The open alerts.
 * @param area - The open area.
 */
function renderService(alerts: AlertListItem[] | null, area = "now", label = "Now") {
  return render(
    <MemoryRouter>
      <BlockPage kind="service" name="orders" alerts={alerts} area={area} areaLabel={label} head={<h1>orders</h1>}>
        <p>content</p>
      </BlockPage>
    </MemoryRouter>,
  );
}

/** The panel, found by its heading. */
function panel() {
  return screen.getByRole("region", { name: /needs? you/ });
}

beforeEach(() => {
  localStorage.clear();
});

describe("BlockPage", () => {
  it("BlockPage_Now_ListsEveryOpenAlertUnderTheHeaderBeforeTheContent", () => {
    renderService([routeAlert, nowAlert]);

    expect(within(panel()).getByRole("heading", { level: 2 })).toHaveTextContent("2 need you");
    const fixes = within(panel()).getAllByRole("link", { name: /What it means and how to fix it/ });
    expect(fixes.map((link) => link.getAttribute("href"))).toEqual(["/alerts/route-alert", "/alerts/now-alert"]);

    // The header runs above it at the full width, and the content follows it.
    const [head, needs, content] = [screen.getByRole("heading", { level: 1 }), panel(), screen.getByText("content")];
    expect(head.compareDocumentPosition(needs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(needs.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });

  it("BlockPage_Now_DrawsEachAlertAsOneRowWithItsLevelMarkAndHowToFixIt", () => {
    renderService([routeAlert, nowAlert]);

    const [first] = within(panel()).getAllByRole("listitem");
    const row = within(first as HTMLElement).getByRole("link");

    // The whole row opens what it means and how to fix it; its level is a mark and a word, not a pill (VEY-218).
    expect(row).toHaveAttribute("href", "/alerts/route-alert");
    // A screen reader hears what the eye reads on the row: its level and how long it has been open.
    expect(row).toHaveAccessibleName(/critical · open/i);
    expect(row).toHaveTextContent("How to fix");
    expect(row.querySelector(".level-mark")).not.toBeNull();
    expect(first).toHaveTextContent(/Critical · open/);
    expect(panel().querySelector(".needs-you-pill")).toBeNull();
  });

  it("BlockPage_Area_ListsOnlyTheAlertsItsCountCovers", () => {
    renderService([routeAlert, nowAlert], "routes", "Routes");

    expect(within(panel()).getByRole("heading", { level: 2 })).toHaveTextContent("1 needs you in Routes");
    expect(within(panel()).getAllByRole("listitem")).toHaveLength(1);
    expect(within(panel()).getByRole("listitem")).toHaveTextContent("Critical");
  });

  it("BlockPage_AreaWithoutAlerts_DrawsNoPanel", () => {
    renderService([nowAlert], "routes", "Routes");

    expect(screen.queryByRole("region", { name: /needs? you/ })).not.toBeInTheDocument();
    expect(screen.getByText("content")).toBeInTheDocument();
  });

  it("BlockPage_NoAlertsOrUnknown_DrawsNoPanel", () => {
    const { rerender } = renderService([]);
    expect(screen.queryByRole("region", { name: /needs? you/ })).not.toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <BlockPage kind="service" name="orders" alerts={null}>
          <p>content</p>
        </BlockPage>
      </MemoryRouter>,
    );
    expect(screen.queryByRole("region", { name: /needs? you/ })).not.toBeInTheDocument();
    expect(screen.getByText("content")).toBeInTheDocument();
  });

  it("BlockPage_ManyAlerts_ShowsSixAndLeadsToTheRest", () => {
    const many = Array.from({ length: 8 }, (_, index) => ({ ...routeAlert, id: `alert-${index}` }));
    renderService(many);

    expect(within(panel()).getAllByRole("listitem")).toHaveLength(6);
    expect(within(panel()).getByRole("link", { name: "2 more" })).toHaveAttribute(
      "href",
      `/alerts?state=open&q=orders`,
    );
  });

  it("BlockPage_Database_SaysTheServerAreaOfEachAlert", () => {
    render(
      <MemoryRouter>
        <BlockPage kind="database" name={server} alerts={[sqlProdHeadBlockerAlert, sqlProdBackupAlert]}>
          <p>content</p>
        </BlockPage>
      </MemoryRouter>,
    );

    const items = within(panel()).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent(/Blocking · open /);
    expect(items[1]).toHaveTextContent(/Databases · open /);
    // The page already names the server, so the rows leave it out.
    expect(items[1]).not.toHaveTextContent("sql-prod-01:");
  });

  it("BlockPage_Hidden_StaysHiddenUntilANewAlertOpens", async () => {
    const user = userEvent.setup();
    const { rerender } = renderService([routeAlert]);

    await user.click(within(panel()).getByRole("button", { name: "Hide what needs you" }));
    expect(screen.queryByRole("region", { name: /needs? you/ })).not.toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <BlockPage kind="service" name="orders" alerts={[routeAlert, nowAlert]}>
          <p>content</p>
        </BlockPage>
      </MemoryRouter>,
    );

    expect(panel()).toBeInTheDocument();
  });
});
