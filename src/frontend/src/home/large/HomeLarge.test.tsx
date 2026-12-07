import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../api/client";
import { api } from "../../api/client";
import type { HistogramBucket } from "../../api/types";
import { historyItems, historySummary } from "../../alerts/testAlertHistory";
import { App } from "../../app/App";
import { SessionProvider } from "../../session/SessionProvider";
import { expectNoDeadMarks } from "../../ui/instruments";
import { stormSnapshot } from "../testSnapshots";

vi.mock("../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      setupStatus: vi.fn(),
      currentSession: vi.fn(),
      signOut: vi.fn(),
      home: vi.fn(),
      alertSummary: vi.fn(),
      alerts: vi.fn(),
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

/** Makes every `min-width` and `min-height` media query answer as this screen would; other queries do not match. */
function screenSize(width: number, height: number) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const limits = [...query.matchAll(/min-(width|height):\s*(\d+)px/g)];

    return {
      matches:
        limits.length > 0 && limits.every(([, side, size]) => (side === "width" ? width : height) >= Number(size)),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    };
  });
}

/** The address the router is at, for a test to read after a mark opens. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}`}</p>;
}

function renderHome() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <SessionProvider>
        <App />
      </SessionProvider>
      <Where />
    </MemoryRouter>,
  );
}

/** A full day of hours ending in the storm hour, as the API sends it since VEY-24. */
function day(): HistogramBucket[] {
  return Array.from({ length: 24 }, (_, index) => ({
    start: new Date(Date.UTC(2026, 10, 6, 8 + index)).toISOString(),
    total: 10_000,
    errors: index === 23 ? 580 : 2,
  }));
}

beforeEach(() => {
  vi.mocked(api.currentSession).mockResolvedValue(viewer);
  vi.mocked(api.home).mockResolvedValue(stormSnapshot);
  vi.mocked(api.alertSummary).mockResolvedValue(historySummary);
  vi.mocked(api.alerts).mockResolvedValue({ items: historyItems, next: null });
  localStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Home on large screens", () => {
  it("keeps the estate in the forecast below 1800 px and asks for no alerts", async () => {
    screenSize(1440, 900);

    renderHome();

    expect(await screen.findByRole("region", { name: "Needs you" })).toBeInTheDocument();
    const forecast = document.querySelector(".forecast") as HTMLElement;
    expect(within(forecast).getByRole("region", { name: "Services and hosts" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Disks" })).not.toBeInTheDocument();
    expect(api.alerts).not.toHaveBeenCalled();
  });

  it("moves the estate into its own column from 1800 px", async () => {
    screenSize(1920, 1080);

    renderHome();

    const blocks = await screen.findByRole("region", { name: "Services and hosts" });
    const services = within(blocks).getByRole("list", { name: "Services" });
    expect(within(services).getAllByRole("listitem")).toHaveLength(8);
    expect(within(services).getByRole("link", { name: /payments-gateway/ })).toHaveAttribute(
      "href",
      "/explore/logs?q=service%3Apayments-gateway",
    );
    expect(within(services).getByRole("link", { name: /payments-gateway/ })).toHaveTextContent("21.6%");

    // Hosts come from their alerts and from the disks they report, so a quiet host is listed too.
    const hosts = within(blocks).getByRole("list", { name: "Hosts" });
    expect(
      within(hosts)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["/hosts/db-01", "/hosts/web-01"]);

    // Disks are drawn on their hosts, so there is no separate list of them.
    expect(screen.queryByRole("region", { name: "Disks" })).not.toBeInTheDocument();
    const forecast = document.querySelector(".forecast") as HTMLElement;
    expect(within(forecast).queryByRole("region", { name: "Services and hosts" })).not.toBeInTheDocument();

    expect(screen.getByRole("list", { name: "Hours" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Last 24 hours" })).not.toBeInTheDocument();
    expect(api.alerts).not.toHaveBeenCalled();
  });

  it("fills a wall from 2400 by 1200 px with the day, the month, and the latest alerts", async () => {
    screenSize(3840, 2160);

    renderHome();

    const chart = await screen.findByRole("region", { name: "Last 24 hours" });
    // A day of hours observed, six expected: each a stacked bar.
    const plot = within(chart).getByRole("application", { name: /^Records an hour/ });
    expect(plot.querySelectorAll("[data-mark=bar][data-lead=href]").length).toBeGreaterThan(0);
    expectNoDeadMarks(chart);
    expect(within(chart).getByText(/the busiest hour ahead is 10:00, 1\.6 times an average hour/)).toBeVisible();

    // The month reads its own history, which can arrive after the region is drawn; a slow runner sees it empty first.
    const month = await screen.findByRole("region", { name: "Last 30 days" });
    const days = await within(month).findAllByRole("listitem");
    expect(days).toHaveLength(30);
    expect(days[29]).toHaveAccessibleName("2026-11-10: 3 alerts, worst critical");

    const latest = screen.getByRole("region", { name: "Latest alerts" });
    expect(within(latest).getByRole("link", { name: /payments-gateway logs 21\.6% errors/ })).toHaveAttribute(
      "href",
      `/alerts/${historyItems[0]?.id}`,
    );
    expect(within(latest).getByRole("link", { name: "All alerts" })).toHaveAttribute("href", "/alerts");

    expect(screen.getByRole("region", { name: "Services and hosts" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Disks" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Outlook" })).toBeInTheDocument();
    // The chart shows the hours, so the strip is not repeated.
    expect(screen.queryByRole("list", { name: "Hours" })).not.toBeInTheDocument();
    expect(api.alertSummary).toHaveBeenCalledWith(30, "production", expect.any(AbortSignal));
  });

  it("explains the wall's panels behind their question marks", async () => {
    const user = userEvent.setup();
    screenSize(3840, 2160);

    renderHome();

    expect(await screen.findByRole("button", { name: "What Last 24 hours means" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "What Last 30 days means" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "What Latest alerts means" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Last 30 days" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "What Last 24 hours means" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/records an hour/i);
  });

  it("keeps three columns on a screen as wide but not as tall", async () => {
    screenSize(2560, 1080);

    renderHome();

    expect(await screen.findByRole("region", { name: "Services and hosts" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Last 24 hours" })).not.toBeInTheDocument();
  });

  it("charts the full day the API sends, tints the hour that stormed, and leads an hour to its logs", async () => {
    screenSize(3840, 2160);
    // The server adds up the day and averages its hours (VEY-68).
    vi.mocked(api.home).mockResolvedValue({
      ...stormSnapshot,
      hourly: { ...stormSnapshot.hourly, observed: day(), records: 240_000, errors: 626, averageRecords: 10_000 },
    });

    renderHome();

    const chart = await screen.findByRole("region", { name: "Last 24 hours" });
    expect(within(chart).getByText(/240,000 records in the last 24 hours/)).toBeVisible();
    const plot = within(chart).getByRole("application", { name: /^Records an hour/ });

    // Each hour says its records and errors; the hour of the storm is tinted red and opens its logs in Explore.
    const bars = plot.querySelectorAll("[data-mark=bar]");
    expect(bars).toHaveLength(30);
    const now = bars[23] as Element;
    expect(now).toHaveAccessibleName("Now: 10,000 records, 5.8% errors. Click to read the logs of that hour");
    expect(now).toHaveAttribute(
      "href",
      "/explore/logs?q=&from=2026-11-07T07%3A00%3A00.000Z&to=2026-11-07T08%3A00%3A00.000Z",
    );
    expect(now.querySelector("rect:not(.ins-hit)")?.getAttribute("style")).toContain("--fc-red");
    expect(bars[22]?.querySelector("rect:not(.ins-hit)")?.getAttribute("style")).not.toContain("--fc-red");

    // The expected hours say what is expected and lead nowhere.
    fireEvent.focus(plot);
    // The keyboard starts at the last hour ahead; the first one ahead is five to the left.
    for (let hour = 0; hour < 5; hour += 1) {
      fireEvent.keyDown(plot, { key: "ArrowLeft" });
    }
    expect(within(plot).getByRole("status")).toHaveTextContent(/^08:00 expected: 1\.1× an average hour/);
    expect(within(plot).getByRole("status")).not.toHaveTextContent("Enter opens");
  });

  it("keeps six hours and now in the strip when the API sends the full day", async () => {
    screenSize(1440, 900);
    vi.mocked(api.home).mockResolvedValue({
      ...stormSnapshot,
      hourly: { ...stormSnapshot.hourly, observed: day() },
    });

    renderHome();

    const strip = await screen.findByRole("list", { name: "Hours" });
    const hours = within(strip).getAllByRole("listitem");
    expect(hours).toHaveLength(13);
    expect(hours[0]).toHaveTextContent(/^01/);
    expect(hours[6]).toHaveTextContent("Now5.8%");
  });
});
