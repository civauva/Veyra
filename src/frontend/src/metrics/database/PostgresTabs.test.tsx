import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../api/client";
import { api } from "../../api/client";
import { App } from "../../app/App";
import { SessionProvider } from "../../session/SessionProvider";
import { inSimple } from "../../test/simpleView";
import { expectNoDeadMarks } from "../../ui/instruments";
import { overviewWithPostgres, postgresMetrics } from "../testMetrics";

vi.mock("../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      setupStatus: vi.fn(),
      currentSession: vi.fn(),
      signOut: vi.fn(),
      metricsOverview: vi.fn(),
      databaseMetrics: vi.fn(),
      // The Advice tab shows only when the server has advice (ADR 0067); these tests read no summary.
      thingSummary: vi.fn(() => Promise.reject(new Error("No summary in this test."))),
      metricNames: vi.fn(),
      alerts: vi.fn(),
      databaseLive: vi.fn(),
      databasePermissions: vi.fn(),
      topology: vi.fn(),
    },
  };
});

const viewer = {
  id: "1",
  email: "viewer@example.com",
  displayName: "Dana Kim",
  role: "Viewer" as const,
  timeZone: null,
  look: { chosen: null, default: "forecast", mayChoose: true },
};

const path = "/databases/postgresql/pg-main";

function renderAt(where: string) {
  return render(
    <MemoryRouter initialEntries={[where]}>
      <SessionProvider>
        <App />
      </SessionProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.currentSession).mockResolvedValue(viewer);
  vi.mocked(api.alerts).mockResolvedValue({ items: [], next: null });
  vi.mocked(api.metricsOverview).mockResolvedValue(overviewWithPostgres);
  vi.mocked(api.databaseMetrics).mockResolvedValue(postgresMetrics);
  // The Advanced overview's dependencies (VEY-125) are not what these tests are about.
  vi.mocked(api.topology).mockReturnValue(new Promise(() => {}));
  vi.mocked(api.databaseLive).mockReturnValue(new Promise(() => {}));
  vi.mocked(api.databasePermissions).mockReturnValue(new Promise(() => {}));
});

describe("PostgreSQL server screen", () => {
  it("lists the server on the overview with its connections and wraparound, and leads to its screen", async () => {
    const user = userEvent.setup();
    renderAt("/metrics");

    const databases = await screen.findByRole("region", { name: "Database servers" });
    const card = within(databases).getByRole("article", { name: "pg-main" });
    expect(card).toHaveTextContent("PostgreSQL · production · 3 databases");
    expect(card).toHaveTextContent("86 of 100");
    expect(card).toHaveTextContent("Transactions, the last 24 hours");
    expect(card).toHaveTextContent("Wraparound 52%");

    await user.click(within(card).getByRole("link"));

    expect(await screen.findByRole("heading", { level: 1, name: "pg-main" })).toBeVisible();
    // The heading shows before the screen asks for its figures, so a slow machine would check too early.
    await waitFor(() =>
      expect(api.databaseMetrics).toHaveBeenCalledWith("postgresql", "pg-main", "24h", false, expect.anything()),
    );
  });

  it("opens on its Overview, offers only its own tabs, and never asks SQL Server's agent", async () => {
    renderAt(path);

    const tabs = await screen.findByRole("navigation", { name: "Server views" });
    expect(
      within(tabs)
        .getAllByRole("button")
        .map((tab) => tab.textContent),
    ).toEqual(["Overview", "Databases"]);
    expect(within(tabs).getByRole("button", { name: "Overview" })).toHaveAttribute("aria-current", "page");

    const now = await screen.findByRole("region", { name: "Now" });
    expect(within(now).getByText("86 of 100")).toBeVisible();
    expect(within(now).getByText("Blocked")).toBeVisible();
    expect(within(now).getByText("631")).toBeVisible();
    expect(within(now).getByText("2.6")).toBeVisible();
    expect(within(now).getByText("6:52")).toBeVisible();
    expect(api.databaseLive).not.toHaveBeenCalled();
    expect(api.databasePermissions).not.toHaveBeenCalled();
  });

  it("leads the wraparound ring to the oldest database's row on the Databases tab, and pulses it", async () => {
    const user = userEvent.setup();
    renderAt(`${path}?range=7d`);

    const now = await screen.findByRole("region", { name: "Now" });
    const go = within(now).getByRole("link", { name: "See shop and the other databases" });
    expect(go).toHaveAttribute("href", "/databases/postgresql/pg-main/databases?range=7d#database-row-shop");

    await user.click(go);

    const tabs = screen.getByRole("navigation", { name: "Server views" });
    expect(within(tabs).getByRole("button", { name: "Databases" })).toHaveAttribute("aria-current", "page");
    await waitFor(() => expect(document.getElementById("database-row-shop")).toHaveClass("pulse-once"));
  });

  it("charts connections against the maximum and transactions in the Advanced view, the figures leading there", async () => {
    const user = userEvent.setup();
    localStorage.setItem("veyra.view", "advanced");
    const { container } = renderAt(path);

    const connections = await screen.findByRole("region", { name: "Connections" });
    expect(within(connections).getByRole("application", { name: /^Connections: use the arrow keys/ })).toBeVisible();
    const transactions = screen.getByRole("region", { name: "Transactions" });

    await user.click(screen.getByRole("button", { name: "Commits: 631. See them over the range" }));

    expect(transactions).toHaveFocus();
    expect(transactions).toHaveClass("pulse-once");
    // PostgreSQL has no Live area, so a moment of its charts shows its values and opens nothing.
    expectNoDeadMarks(container);
  });

  it("leaves the figures plain in the Simple view, where no chart is behind them", async () => {
    renderAt(path);

    const now = await screen.findByRole("region", { name: "Now" });
    expect(within(now).getByText("Commits")).toBeVisible();
    expect(within(now).queryByRole("button", { name: /^Commits:/ })).not.toBeInTheDocument();
  });

  it("keeps Simple's Overview to the two rings, blocked sessions, and deadlocks", async () => {
    const { container } = renderAt(path);

    const now = await screen.findByRole("region", { name: "Now" });
    const shown = inSimple(container);
    expect(shown.figures.map((figure) => figure.textContent)).toEqual([
      expect.stringContaining("Connections"),
      expect.stringContaining("Wraparound"),
      expect.stringContaining("Blocked"),
      expect.stringContaining("Deadlocks"),
    ]);
    expect(shown.charts.length).toBeLessThanOrEqual(1);
    for (const name of ["Longest query", "Commits", "Rollbacks"]) {
      expect(within(now).getByText(name).closest(".advanced-only")).not.toBeNull();
    }
  });

  it("says in Simple how many databases there are and which need a look, and leaves the lists to Advanced", async () => {
    const { container } = renderAt(`${path}?tab=databases`);

    const line = await screen.findByText(/^3 databases;/);
    expect(line).toHaveTextContent("3 databases; shop needs a look");
    expect(line.closest(".advanced-only")).toBeNull();
    expect(screen.getByRole("region", { name: "Databases" })).toHaveClass("advanced-only");
    expect(screen.getByRole("region", { name: "Dead rows" })).toHaveClass("advanced-only");
    const shown = inSimple(container);
    expect(shown.figures).toHaveLength(0);
    expect(shown.charts).toHaveLength(0);
  });

  it("lists each database with its size and wraparound, and ranks the tables with the most dead rows", async () => {
    const user = userEvent.setup();
    localStorage.setItem("veyra.view", "advanced");
    const { container } = renderAt(path);

    await user.click(await screen.findByRole("button", { name: "Databases" }));

    const databases = await screen.findByRole("region", { name: "Databases" });
    const shop = within(databases).getByRole("row", { name: /^shop / });
    expect(shop).toHaveTextContent("384 GB");
    expect(shop).toHaveTextContent("+2.9 GB");
    expect(shop).toHaveTextContent("52%");
    expect(shop).toHaveTextContent("7.5%");

    // The server ranks the tables by dead rows; each bar leads to its database in the list above.
    const tables = screen.getByRole("region", { name: "Dead rows" });
    const carts = within(tables).getByRole("link", { name: /^public\.carts: 2\.8M\. Click to see shop in the list/ });
    expect(carts).toHaveAttribute("href", "/databases/postgresql/pg-main/storage#database-row-shop");
    expect(within(tables).getByRole("table", { name: "Tables with dead rows" })).toBeInTheDocument();
    expect(screen.queryByText(/^3 databases;/)).not.toBeInTheDocument();
    expectNoDeadMarks(container);
  });

  it("adds the transaction ID age of each database and every dead-row figure in the Advanced view", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const { container } = renderAt(`${path}?tab=databases`);

    const age = await screen.findByRole("region", { name: "Transaction ID age" });
    expect(within(age).getByRole("link", { name: /^shop: 52%\. Click to see shop in the list/ })).toBeVisible();

    const tables = within(screen.getByRole("region", { name: "Dead rows" })).getByRole("table", {
      name: "Tables with dead rows",
    });
    expect(within(tables).getByRole("row", { name: /carts/ })).toHaveTextContent("1.2M");
    expectNoDeadMarks(container);
  });
});
