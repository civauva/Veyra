import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import type { AlertListItem } from "../../../api/types";
import { sqlProdHeadBlockerAlert } from "../../../metrics/database/testDatabase";
import { serverBackups, serverOverview } from "../../../metrics/database/testServerOverview";
import { SessionProvider } from "../../../session/SessionProvider";
import { inSimple } from "../../../test/simpleView";
import { ConsoleDatabase } from "./ConsoleDatabase";
import { testServerPath } from "./testRender";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();
  const reads = new Map<PropertyKey, ReturnType<typeof vi.fn>>();

  // Every read the screen makes is a mock; one a test gives no answer stays unanswered, as a slow server would.
  return {
    ...original,
    api: new Proxy(
      {},
      {
        get: (_target, name) => {
          if (!reads.has(name)) {
            reads.set(
              name,
              vi.fn(() => new Promise(() => {})),
            );
          }

          return reads.get(name);
        },
      },
    ),
  };
});

/** A Viewer, who reads the page. */
const viewer = {
  id: "1",
  email: "viewer@example.com",
  displayName: "Dana Kim",
  role: "Viewer" as const,
  timeZone: null,
  look: { chosen: null, default: "console", mayChoose: true },
};

/** The server's open alerts as the alerts read pages them. */
function openAlerts(items: AlertListItem[]) {
  vi.mocked(api.alerts).mockResolvedValue({ items, next: null });
}

/** Renders the SQL Server page at an address under the server. */
function renderAt(at: string = `${testServerPath}?range=7d`) {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <SessionProvider>
        <Routes>
          <Route path="/databases/:engine/:server/:area?" element={<ConsoleDatabase />} />
        </Routes>
      </SessionProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.currentSession).mockResolvedValue(viewer);
  vi.mocked(api.databaseOverview).mockResolvedValue(serverOverview);
  vi.mocked(api.databaseBackups).mockResolvedValue(serverBackups);
  openAlerts([]);
});

describe("ConsoleDatabase", () => {
  it("ConsoleDatabase_SimpleNow_ListsWhatNeedsYouWithHowToFixIt", async () => {
    openAlerts([sqlProdHeadBlockerAlert]);
    renderAt();

    const needs = await screen.findByRole("region", { name: /needs you/ });

    expect(needs.closest(".advanced-only")).toBeNull();
    expect(within(needs).getByRole("link", { name: /^What it means and how to fix it: / })).toHaveAttribute(
      "href",
      `/alerts/${sqlProdHeadBlockerAlert.id}`,
    );
  });

  it("ConsoleDatabase_SimpleNow_ShowsAtMostFourFiguresAndOneChart", async () => {
    const { container } = renderAt();

    await screen.findByRole("region", { name: "Figures" });

    const simple = inSimple(container);

    expect(simple.figures.length).toBeLessThanOrEqual(4);
    expect(simple.charts).toHaveLength(1);
    expect(screen.getByRole("list", { name: "Performance in short" }).closest(".advanced-only")).not.toBeNull();
  });

  it("ConsoleDatabase_SimpleStrip_KeepsJobsEventsAndServerToAdvanced", async () => {
    renderAt();

    const strip = await screen.findByRole("navigation", { name: /areas/i });
    const item = (name: string) =>
      within(strip)
        .getByRole("link", { name: new RegExp(`^${name}`) })
        .closest("li");

    for (const name of ["Jobs", "Events", "Server"]) {
      expect(item(name)).toHaveClass("advanced-only");
    }

    for (const name of ["Now", "Blocking", "Backups", "Storage", "Live", "Queries", "Waits"]) {
      expect(item(name)).not.toHaveClass("advanced-only");
    }
  });
});
