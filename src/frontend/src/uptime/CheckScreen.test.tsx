import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { SignedIn } from "../test/signedIn";
import { inSimple } from "../test/simpleView";
import { expectNoDeadMarks } from "../ui/instruments";
import { adminAccess, sessionWith } from "../users/testAccess";
import { CheckScreen } from "./CheckScreen";
import { shopCheck, shopDetail, shopOutages, shopResults, uptimeList } from "./testUptime";
import { UptimeScreen } from "./UptimeScreen";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      uptimeChecks: vi.fn(),
      uptimeCheck: vi.fn(),
      uptimeOutages: vi.fn(),
      uptimeResults: vi.fn(),
      homeEnvironments: vi.fn(),
      thingSummary: vi.fn(() => Promise.reject(new Error("No summary in this test."))),
    },
  };
});

/** The address the router is at, for a test to read after a mark opens. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}`}</p>;
}

function renderAt(path: string) {
  return render(
    <SignedIn session={sessionWith("Viewer", { ...adminAccess, isAdmin: false, areas: { uptime: "view" } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/checks" element={<UptimeScreen />} />
          <Route path="/checks/:id/:area?" element={<CheckScreen />} />
        </Routes>
        <Where />
      </MemoryRouter>
    </SignedIn>,
  );
}

const page = `/checks/${shopCheck.id}`;

beforeEach(() => {
  localStorage.clear();
  vi.mocked(api.uptimeChecks).mockResolvedValue(uptimeList);
  vi.mocked(api.uptimeCheck).mockResolvedValue(shopDetail);
  vi.mocked(api.uptimeOutages).mockResolvedValue(shopOutages);
  vi.mocked(api.uptimeResults).mockResolvedValue(shopResults);
  vi.mocked(api.homeEnvironments).mockResolvedValue({ all: null, environments: [] });
});

describe("CheckScreen instruments", () => {
  it("CheckScreen_ResponseMoment_ListsTheRunsOfThatStep", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const { container } = renderAt(`${page}?range=6h`);

    const chart = await screen.findByRole("application", { name: /^Response time of Shop/ });
    expectNoDeadMarks(container);

    fireEvent.focus(chart);
    fireEvent.keyDown(chart, { key: "Home" });
    expect(within(chart).getByRole("status")).toHaveTextContent("Click to list the runs then · Enter opens");
    fireEvent.keyDown(chart, { key: "Enter" });

    // The first step starts 09:36 and lasts six minutes: its runs are those before 09:42.
    expect(screen.getByTestId("address")).toHaveTextContent(
      `${page}/runs?before=2026-12-01T09%3A42%3A00.000Z&range=6h`,
    );
  });

  it("CheckScreen_Figures_OpenTheAreasTheySumUp", async () => {
    localStorage.setItem("veyra.view", "advanced");
    renderAt(`${page}?range=6h`);

    const figures = await screen.findByRole("region", { name: "Figures" });
    expect(within(figures).getByRole("link", { name: /^Uptime/ })).toHaveAttribute("href", `${page}/outages?range=6h`);
  });

  it("CheckScreen_Simple_LeadsNowhereIntoTheAdvancedHistories", async () => {
    const { container } = renderAt(`${page}?range=6h`);

    const chart = await screen.findByRole("application", { name: /^Response time of Shop/ });
    const figures = screen.getByRole("region", { name: "Figures" });
    expect(within(figures).queryByRole("link")).toBeNull();
    expectNoDeadMarks(container);

    fireEvent.focus(chart);
    expect(within(chart).getByRole("status")).not.toHaveTextContent("Enter opens");
  });

  it("CheckScreen_Simple_ShowsAtMostFourFiguresAndLeavesTheLastRunToAdvanced", async () => {
    vi.mocked(api.uptimeCheck).mockResolvedValue({
      ...shopDetail,
      check: { ...shopCheck, certificateExpiresAt: null },
    });
    const { container } = renderAt(`${page}?range=6h`);

    await screen.findByRole("application", { name: /^Response time of Shop/ });
    const shown = inSimple(container);

    expect(shown.figures.map((figure) => figure.querySelector("h2")?.textContent)).toEqual([
      "State",
      "Uptime",
      "Response",
    ]);
    expect(shown.charts).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Last run" }).closest(".advanced-only")).not.toBeNull();
  });

  it("CheckScreen_Simple_ShowsTheCertificateAsItsFourthFigure", async () => {
    const { container } = renderAt(`${page}?range=6h`);

    await screen.findByRole("application", { name: /^Response time of Shop/ });

    expect(inSimple(container).figures.map((figure) => figure.querySelector("h2")?.textContent)).toEqual([
      "State",
      "Uptime",
      "Response",
      "Certificate",
    ]);
  });

  it("CheckScreen_SimpleOutagesArea_SaysItIsAdvancedAndReadsNothing", async () => {
    renderAt(`${page}/outages`);

    expect(await screen.findByText(/Outages are part of the Advanced view/)).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Outages" })).toBeNull();
    expect(api.uptimeOutages).not.toHaveBeenCalled();
  });

  it("CheckScreen_Outages_AreATableWhoseRowsListTheRunsAroundThem", async () => {
    localStorage.setItem("veyra.view", "advanced");
    const { container } = renderAt(`${page}/outages`);

    const outages = await screen.findByRole("region", { name: "Outages" });
    const table = await within(outages).findByRole("table", { name: "Outages" });
    const [, still, over] = within(table).getAllByRole("row");

    expect(still).toHaveTextContent("still down");
    expect(within(still as HTMLElement).getByRole("link")).toHaveAttribute("href", `${page}/runs`);
    expect(within(over as HTMLElement).getByRole("link")).toHaveAttribute(
      "href",
      `${page}/runs?before=2026-12-01T03%3A13%3A00.000Z`,
    );
    expectNoDeadMarks(container);
  });

  it("CheckScreen_RunsBefore_AsksForTheRunsBeforeItAndLeadsBackToTheNewest", async () => {
    const user = userEvent.setup();
    localStorage.setItem("veyra.view", "advanced");
    const { container } = renderAt(`${page}/runs?before=2026-12-01T03%3A13%3A00.000Z`);

    const runs = await screen.findByRole("region", { name: "Recent runs" });
    await within(runs).findByRole("table", { name: "Recent runs" });
    expect(api.uptimeResults).toHaveBeenCalledWith(shopCheck.id, "2026-12-01T03:13:00.000Z", expect.any(AbortSignal));
    expectNoDeadMarks(container);

    await user.click(within(runs).getByRole("link", { name: "Show the newest runs" }));
    expect(screen.getByTestId("address")).toHaveTextContent(new RegExp(`^${page}/runs$`));
  });

  it("UptimeScreen_Checks_AreATableWhoseRowsOpenTheCheck", async () => {
    const { container } = renderAt("/checks?range=6h");

    const list = await screen.findByRole("region", { name: "Checks" });
    const shop = within(list).getByRole("link", { name: /^Shop/ });

    expect(shop).toHaveAttribute("data-mark", "row");
    expect(shop).toHaveAttribute("href", `${page}?range=6h`);
    expectNoDeadMarks(container);
  });
});
