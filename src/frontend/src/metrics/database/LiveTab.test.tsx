import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../api/client";
import { api } from "../../api/client";
import { hiddenMarker } from "../../ui/hidden";
import { expectNoDeadMarks } from "../../ui/instruments";
import { LiveTab } from "./LiveTab";
import { liveQuietView, liveView, monthlyReportHash } from "./testDatabase";

vi.mock("../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  // No Veyra agent reads the fixtures' server, so the tab offers no Watch now (ADR 0085).
  const notManaged = () => Promise.reject(new original.ApiError(404, "Not found"));

  return { ...original, api: { databaseLive: vi.fn(), sqlServerWatch: vi.fn(notManaged) } };
});

/** Shows the address, so a test can see what opening a session put into it. */
function Address() {
  const location = useLocation();

  return <output aria-label="Address">{location.search}</output>;
}

/** Renders the tab for the SQL Server of the fixtures, at an address of the Live area. */
function renderTab(advanced: boolean, onAdvanced = vi.fn(), address = "/?range=6h") {
  return render(
    <MemoryRouter initialEntries={[address]}>
      <LiveTab
        engine="microsoft.sql_server"
        server="sql-prod-01"
        at={null}
        advanced={advanced}
        onNow={vi.fn()}
        onAdvanced={onAdvanced}
      />
      <Address />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(api.databaseLive).mockResolvedValue(liveView);
});

describe("LiveTab", () => {
  it("leads the Simple view with the worst finding and lists what runs", async () => {
    renderTab(false);

    expect(await screen.findByRole("heading", { level: 2, name: "One connection holds up another" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Open connection 73" })).toBeVisible();
    expect(screen.getByRole("link", { name: /logs/ })).toHaveAttribute(
      "href",
      "/explore/logs?around=2026-11-10T11%3A00%3A08Z&q=service%3Ashop-admin",
    );

    const running = screen.getByRole("region", { name: "Running now" });
    expect(within(running).getByText("Monthly sales by region")).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Sessions" })).not.toBeInTheDocument();
  });

  it("opens a session panel from a running row", async () => {
    const user = userEvent.setup();
    renderTab(false);

    const running = await screen.findByRole("region", { name: "Running now" });
    await user.click(within(running).getByRole("button", { name: /Monthly sales by region/ }));

    expect(screen.getByRole("dialog")).toHaveTextContent("EXEC dbo.MonthlyReport @month");
  });

  it("keeps the open session in the address, so Back closes it and a link opens it", async () => {
    const user = userEvent.setup();
    renderTab(false);

    const running = await screen.findByRole("region", { name: "Running now" });
    await user.click(within(running).getByRole("button", { name: /Monthly sales by region/ }));

    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent("session=203");

    await user.click(screen.getByRole("button", { name: "Close the session" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Address" })).not.toHaveTextContent("session=");
  });

  it("opens the session the address names", async () => {
    renderTab(false, vi.fn(), "/?range=6h&session=203");

    const panel = await screen.findByRole("dialog");
    expect(panel).toHaveTextContent("Connection 203");
    expect(within(panel).getByRole("link", { name: /Open the statement/ })).toHaveAttribute(
      "href",
      `/databases/microsoft.sql_server/sql-prod-01/queries/${monthlyReportHash}?plan=0xA1&range=6h`,
    );
  });

  it("offers the Advanced view from a finding", async () => {
    const user = userEvent.setup();
    const onAdvanced = vi.fn();
    renderTab(false, onAdvanced);

    await user.click(await screen.findByRole("button", { name: /See it in Advanced/ }));

    expect(onAdvanced).toHaveBeenCalledOnce();
  });

  it("shows the blocking tree and every session in the Advanced view", async () => {
    renderTab(true);

    expect(await screen.findByRole("heading", { level: 2, name: "Blocking now" })).toBeVisible();

    const sessions = screen.getByRole("region", { name: "Sessions" });
    expect(within(sessions).getAllByRole("row").length).toBeGreaterThan(3);
  });

  it("draws the sessions on the shared table: a row opens the session beside it, its statement its page", async () => {
    const user = userEvent.setup();
    const { container } = renderTab(true);

    const table = await screen.findByRole("table", { name: "Sessions" });
    expectNoDeadMarks(container);
    expect(within(table).getByRole("link", { name: /EXEC dbo.MonthlyReport/ })).toHaveAttribute(
      "href",
      `/databases/microsoft.sql_server/sql-prod-01/queries/${monthlyReportHash}?plan=0xA1&range=6h`,
    );

    await user.click(within(table).getByRole("button", { name: /^Session 203/ }));

    expect(screen.getByRole("dialog")).toHaveTextContent("Session 203");
    expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent("session=203");
    expect(
      within(table)
        .getByRole("button", { name: /^Session 203/ })
        .closest("tr"),
    ).toHaveAttribute("aria-current", "true");
  });

  it("marks the open session's row in the blocking tree", async () => {
    const user = userEvent.setup();
    renderTab(true);

    const tree = await screen.findByRole("region", { name: "Blocking now" });
    await user.click(within(tree).getByRole("button", { name: /^session\s*117$/ }));

    expect(screen.getByRole("dialog")).toBeVisible();
    const open = tree.querySelector("[aria-current='true']");
    expect(open).toHaveTextContent("117");
    expect(
      within(tree)
        .getByRole("button", { name: /^session\s*73$/ })
        .closest("[aria-current]"),
    ).toBeNull();
  });

  it("says nobody waits when nothing blocks", async () => {
    vi.mocked(api.databaseLive).mockResolvedValue(liveQuietView);
    renderTab(false);

    expect(await screen.findByText("nobody waits")).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Who waits for whom" })).not.toBeInTheDocument();
  });
});

describe("LiveTab for a person whose teams hide SQL text", () => {
  it("LiveTab_StatementHidden_DrawsTheMarkerAndOffersNothingToCopy", async () => {
    // The server replaces each statement's text before the answer leaves Veyra (ADR 0047); the names it derives stay.
    const hide = <T extends { text: string }>(session: T): T => ({ ...session, text: hiddenMarker });
    vi.mocked(api.databaseLive).mockResolvedValue({
      ...liveView,
      running: liveView.running.map(hide),
      sessions: liveView.sessions.map(hide),
      chained: liveView.chained.map(hide),
    });
    const user = userEvent.setup();
    renderTab(false);

    const running = await screen.findByRole("region", { name: "Running now" });
    expect(within(running).getByText("Monthly sales by region")).toBeVisible();
    await user.click(within(running).getByRole("button", { name: /Monthly sales by region/ }));

    const panel = screen.getByRole("dialog");
    expect(within(panel).getByText(hiddenMarker)).toHaveClass("hidden-value");
    expect(panel).not.toHaveTextContent("EXEC dbo.MonthlyReport");
    expect(within(panel).queryByRole("button", { name: "Copy the statement" })).not.toBeInTheDocument();
  });
});
