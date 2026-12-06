import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../api/client";
import { api } from "../../api/client";
import { expectNoDeadMarks } from "../../ui/instruments";
import { ServerTab } from "./ServerTab";
import { availabilityView, configurationView, serverView } from "./testDatabase";

vi.mock("../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: { databaseServer: vi.fn(), databaseAvailability: vi.fn(), databaseConfiguration: vi.fn() },
  };
});

/** The address the router is at, for a test to read after a mark opens. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}${location.hash}`}</p>;
}

/** Renders the Server area of the fixtures' SQL Server over the last 7 days. */
function renderTab(advanced: boolean) {
  return render(
    <MemoryRouter initialEntries={["/databases/microsoft.sql_server/sql-prod-01/server?range=7d"]}>
      <ServerTab engine="microsoft.sql_server" server="sql-prod-01" range="7d" advanced={advanced} />
      <Where />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(api.databaseServer).mockResolvedValue(serverView);
  vi.mocked(api.databaseAvailability).mockResolvedValue(availabilityView);
  vi.mocked(api.databaseConfiguration).mockResolvedValue(configurationView);
});

describe("ServerTab", () => {
  it("ServerTab_Simple_SaysHowTheServerIsWithoutTheDetail", async () => {
    renderTab(false);

    expect(await screen.findByRole("region", { name: "The server" })).toBeVisible();
    expect(await screen.findByText("Every replica, log-shipped database, and node is healthy.")).toBeVisible();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("application")).not.toBeInTheDocument();
  });

  it("ServerTab_CpuMoment_OpensLiveAtThatMoment", async () => {
    renderTab(true);

    const plot = await screen.findByRole("application", { name: /^CPU: use the arrow keys/ });
    fireEvent.focus(plot);
    expect(screen.getByRole("status")).toHaveTextContent("Click to see the sessions at that moment");

    fireEvent.keyDown(plot, { key: "Home" });
    fireEvent.keyDown(plot, { key: "Enter" });

    const [first] = serverView.sqlCpuLine.points;
    expect(screen.getByTestId("address")).toHaveTextContent(
      `/databases/microsoft.sql_server/sql-prod-01/live?at=${encodeURIComponent(first?.at ?? "")}&range=7d`,
    );
  });

  it("ServerTab_Advanced_LeadsReplicasToTheirServerAndDatabasesToTheirDetails", async () => {
    const { container } = renderTab(true);

    const replicas = await screen.findByRole("table", { name: "Replicas" });
    expect(within(replicas).getByRole("link", { name: "sql-prod-02" })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-prod-02?range=7d",
    );
    // The server itself is the page already open.
    expect(within(replicas).queryByRole("link", { name: "sql-prod-01" })).not.toBeInTheDocument();

    const databases = screen.getByRole("table", { name: "Availability databases" });
    expect(within(databases).getByRole("link", { name: "shop" })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-prod-01/storage?range=7d#database-detail-shop",
    );
    expect(within(screen.getByRole("table", { name: "Cluster nodes" })).getByText("sql-prod-01")).toBeVisible();

    const settings = await screen.findByRole("table", { name: "Settings" });
    expect(within(settings).getByRole("row", { name: /max degree of parallelism/ })).toHaveTextContent("8");
    expectNoDeadMarks(container);
  });
});
