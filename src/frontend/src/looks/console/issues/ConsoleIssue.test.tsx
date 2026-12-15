import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import type { Session } from "../../../api/types";
import { pspIssueDetails } from "../../../issues/testIssues";
import { SignedIn } from "../../../test/signedIn";
import { inSimple } from "../../../test/simpleView";
import { ConsoleIssue } from "./ConsoleIssue";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { issue: vi.fn(), searchLogs: vi.fn() } };
});

const viewer: Session = {
  id: "1",
  email: "a@example.com",
  displayName: "Ana",
  role: "Viewer",
  timeZone: "UTC",
  look: { chosen: "console", default: "console", mayChoose: true },
};

beforeEach(() => {
  vi.mocked(api.issue).mockResolvedValue(pspIssueDetails);
  vi.mocked(api.searchLogs).mockResolvedValue({ items: [], nextCursor: null });
});

/** Renders the issue page at an address. */
function renderAt(path: string) {
  return render(
    <SignedIn session={viewer}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/issues/:id" element={<ConsoleIssue />} />
        </Routes>
      </MemoryRouter>
    </SignedIn>,
  );
}

describe("ConsoleIssue", () => {
  it("ConsoleIssue_Simple_ShowsAtMostFourFiguresOneChartAndLeavesTheLatestErrorsToAdvanced", async () => {
    localStorage.setItem("veyra.view", "simple");
    const { container } = renderAt("/issues/42");

    const records = await screen.findByRole("heading", { name: "Latest errors" });
    const shown = inSimple(container);

    expect(shown.figures.length).toBeLessThanOrEqual(4);
    expect(shown.charts.length).toBeLessThanOrEqual(1);
    expect(records.closest(".advanced-only")).not.toBeNull();
    localStorage.removeItem("veyra.view");
  });

  it("ConsoleIssue_LinksToItsErrors_KeepTheRangeOfTheAddress", async () => {
    renderAt("/issues/42?range=7d");

    const all = await screen.findByRole("link", { name: "Show all →" });
    const params = new URLSearchParams(all.getAttribute("href")?.split("?")[1]);

    expect(all.getAttribute("href")?.startsWith("/explore/logs?")).toBe(true);
    expect(params.get("q")).toBe(pspIssueDetails.query);
    expect(params.get("range")).toBe("7d");
  });
});

describe("ConsoleIssue times", () => {
  it("ConsoleIssue_FirstAndLastSeen_ReadDayFirstWithoutMilliseconds", async () => {
    render(
      <SignedIn session={viewer}>
        <MemoryRouter initialEntries={["/issues/42"]}>
          <Routes>
            <Route path="/issues/:id" element={<ConsoleIssue />} />
          </Routes>
        </MemoryRouter>
      </SignedIn>,
    );

    // A day and a clock, as "Nov 9 07:34", never "07:34:12.000" (VEY-241).
    expect((await screen.findAllByText(/^Nov 9 07:34$/))[0]).toBeVisible();
    expect(screen.queryByText(/\d\d:\d\d:\d\d\.\d{3}/)).toBeNull();
  });
});
