import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../api/client";
import { api } from "../../api/client";
import { expectNoDeadMarks } from "../../ui/instruments";
import { BlockingTab } from "./BlockingTab";
import { blockingView } from "./testDatabase";

vi.mock("../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { databaseBlocking: vi.fn() } };
});

/** Renders the tab for the SQL Server of the fixtures over the last 24 hours. */
function renderTab(advanced: boolean) {
  return render(
    <MemoryRouter>
      <BlockingTab engine="microsoft.sql_server" server="sql-prod-01" range="24h" advanced={advanced} />
    </MemoryRouter>,
  );
}

/** Live at a moment, as the server's marks lead there. */
const liveAt = (at: string) =>
  `/databases/microsoft.sql_server/sql-prod-01/live?${new URLSearchParams({ at, range: "24h" }).toString()}`;

beforeEach(() => {
  vi.mocked(api.databaseBlocking).mockResolvedValue(blockingView);
});

describe("BlockingTab", () => {
  it("tells each episode in a sentence that opens Live at the moment it began", async () => {
    const { container } = renderTab(false);

    const episodes = await screen.findByRole("table", { name: "Blocking episodes" });
    expect(within(episodes).getByRole("link", { name: /Shop.Admin on admin-01 held a lock/ })).toHaveAttribute(
      "href",
      liveAt("2026-11-10T10:53:00Z"),
    );
    expect(episodes).not.toHaveTextContent("UPDATE dbo.Orders SET Status = 'Hold'");
    expectNoDeadMarks(container);
  });

  it("adds the head blocker, its statement, and how long others waited in the Advanced view", async () => {
    const { container } = renderTab(true);

    const episodes = await screen.findByRole("table", { name: "Blocking episodes" });
    expect(episodes).toHaveTextContent("Session 73");
    expect(episodes).toHaveTextContent("sleeping, open transaction");
    expect(episodes).toHaveTextContent("UPDATE dbo.Orders SET Status = 'Hold'");
    expectNoDeadMarks(container);
  });

  it("lists each deadlock with its sessions, the victim marked, leading to Live at its moment", async () => {
    renderTab(true);

    const deadlocks = await screen.findByRole("table", { name: "Deadlocks" });
    expect(within(deadlocks).getByRole("link", { name: /Two updates of Orders and Customers/ })).toHaveAttribute(
      "href",
      liveAt("2026-11-10T09:12:00Z"),
    );
    expect(deadlocks).toHaveTextContent("ended by SQL Server");
    expect(deadlocks).toHaveTextContent("UPDATE dbo.Customers SET Balance = 0");
    expect(deadlocks).toHaveTextContent("KEY dbo.Orders.PK_Orders");
  });
});
