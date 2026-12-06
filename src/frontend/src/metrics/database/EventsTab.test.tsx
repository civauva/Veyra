import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../api/client";
import { api } from "../../api/client";
import type { ServerEvent } from "../../api/types";
import { expectNoDeadMarks } from "../../ui/instruments";
import { EventsTab } from "./EventsTab";
import { eventsView } from "./testDatabase";

vi.mock("../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { databaseEvents: vi.fn() } };
});

/** A failed login, which the login rule explains, and a quiet event that needs nothing. */
const moreEvents: ServerEvent[] = [
  ...eventsView,
  {
    at: "2026-11-10T08:00:00Z",
    name: "security_error_ring_buffer_recorded",
    severity: "caution",
    words: "A login failed",
    error: 18456,
    errorSeverity: 14,
    wait: "",
    message: "Login failed for user 'sa'.",
  },
  {
    at: "2026-11-10T07:00:00Z",
    name: "connectivity_ring_buffer_recorded",
    severity: "ok",
    words: "A connection closed",
    error: 0,
    errorSeverity: 0,
    wait: "",
    message: "",
  },
];

/** Renders the tab for the SQL Server of the fixtures over the last 24 hours. */
function renderTab(advanced: boolean) {
  return render(
    <MemoryRouter>
      <EventsTab engine="microsoft.sql_server" server="sql-prod-01" range="24h" advanced={advanced} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(api.databaseEvents).mockResolvedValue(moreEvents);
});

describe("EventsTab", () => {
  it("leads from an event that needs a look to what it means and how to fix it", async () => {
    const { container } = renderTab(false);

    const events = await screen.findByRole("table", { name: "Events" });
    expect(within(events).getByRole("link", { name: "A login failed" })).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/alerts\/rules\/db-login-failures\?.*#fix$/),
    );
    // An event that needs nothing stands for nothing more: it is drawn, not a link.
    expect(within(events).queryByRole("link", { name: "A connection closed" })).not.toBeInTheDocument();
    expect(events).toHaveTextContent("A connection closed");
    expect(events).not.toHaveTextContent("xml_deadlock_report");
    expectNoDeadMarks(container);
  });

  it("adds each event's fields and SQL Server's message in the Advanced view", async () => {
    const { container } = renderTab(true);

    const events = await screen.findByRole("table", { name: "Events" });
    expect(events).toHaveTextContent("xml_deadlock_report");
    expect(events).toHaveTextContent("1205");
    expect(events).toHaveTextContent("chosen as the deadlock victim");
    expectNoDeadMarks(container);
  });

  it("EventsTab_DeadlockInSimple_LeadsToHowToFixIt_NotToAnAdvancedPart", async () => {
    // Console lists the deadlocks only in Advanced, so a deadlock in Simple leads to its rule's fix.
    renderTab(false);

    const events = await screen.findByRole("table", { name: "Events" });
    expect(within(events).getByRole("link", { name: "A deadlock happened" })).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/alerts\/rules\/db-deadlocks\?.*#fix$/),
    );
  });

  it("EventsTab_DeadlockInAdvanced_LeadsToTheDeadlocksOnBlocking", async () => {
    renderTab(true);

    const events = await screen.findByRole("table", { name: "Events" });
    expect(within(events).getByRole("link", { name: /^A deadlock happened/ })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-prod-01/blocking?range=24h#blocking-deadlocks-part",
    );
  });
});
