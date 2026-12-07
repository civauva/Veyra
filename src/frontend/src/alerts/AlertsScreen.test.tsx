import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { AlertListItem, AlertSummary } from "../api/types";
import { App } from "../app/App";
import { stormSnapshot } from "../home/testSnapshots";
import { SessionProvider } from "../session/SessionProvider";
import { expectNoDeadMarks } from "../ui/instruments";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      setupStatus: vi.fn(),
      currentSession: vi.fn(),
      signOut: vi.fn(),
      home: vi.fn(),
      alerts: vi.fn(),
      alertSummary: vi.fn(),
      logRules: vi.fn().mockResolvedValue({ rules: [], limit: 200 }),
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

const days = Array.from({ length: 30 }, (_, index) => ({
  date: new Date(Date.parse("2026-10-12T00:00:00Z") + index * 86_400_000).toISOString().slice(0, 10),
  count: index === 29 ? 2 : index === 4 ? 1 : 0,
  worst: index === 29 ? ("Critical" as const) : index === 4 ? ("Warning" as const) : null,
}));

const summary: AlertSummary = {
  from: "2026-10-12T00:00:00Z",
  to: "2026-11-10T07:34:00Z",
  open: 2,
  openCriticals: 1,
  openWarnings: 1,
  openAdvice: 0,
  total: 3,
  criticals: 1,
  resolved: 1,
  medianSeconds: 18 * 60,
  rules: [
    {
      rule: "error-rate",
      count: 2,
      enabled: true,
      adviceThreshold: null,
      warningThreshold: 0.01,
      criticalThreshold: 0.05,
      windowSeconds: 300,
    },
    {
      rule: "latency-p95",
      count: 0,
      enabled: true,
      adviceThreshold: null,
      warningThreshold: 1,
      criticalThreshold: 3,
      windowSeconds: 300,
    },
    {
      rule: "disk-space",
      count: 0,
      enabled: false,
      adviceThreshold: null,
      warningThreshold: 0.9,
      criticalThreshold: 0.95,
      windowSeconds: 300,
    },
    {
      rule: "disk-filling",
      count: 1,
      enabled: true,
      adviceThreshold: 14,
      warningThreshold: 3,
      criticalThreshold: 1,
      windowSeconds: 86_400,
    },
  ],
  days,
};

const disk: AlertListItem = {
  id: "alert-disk",
  rule: "disk-filling",
  pageArea: "resources",
  environment: "production",
  block: { kind: "host", name: "web-01", part: "/", id: "host:production/web-01" },
  severity: "Warning",
  worst: "Warning",
  value: 9.2,
  peak: 9.2,
  peakAt: "2026-11-10T07:30:00Z",
  threshold: 14,
  windowSeconds: 86_400,
  openedAt: "2026-11-10T03:20:00Z",
  updatedAt: "2026-11-10T07:34:00Z",
  resolvedAt: null,
  area: null,
};

const errors: AlertListItem = {
  ...disk,
  id: "alert-errors",
  rule: "error-rate",
  block: { kind: "service", name: "payments-gateway", part: null, id: "service:production/payments-gateway" },
  severity: "Critical",
  worst: "Critical",
  value: 0.216,
  peak: 0.241,
  peakAt: "2026-11-10T07:12:00Z",
  threshold: 0.05,
  windowSeconds: 300,
  openedAt: "2026-11-10T06:58:00Z",
};

const old: AlertListItem = {
  ...errors,
  id: "alert-old",
  block: { kind: "service", name: "billing-worker", part: null, id: "service:production/billing-worker" },
  severity: "Warning",
  worst: "Warning",
  value: 0.002,
  peak: 0.013,
  peakAt: "2026-10-16T05:40:00Z",
  openedAt: "2026-10-16T05:31:00Z",
  resolvedAt: "2026-10-16T05:58:00Z",
};

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SessionProvider>
        <App />
      </SessionProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(api.currentSession).mockResolvedValue(viewer);
  vi.mocked(api.alertSummary).mockResolvedValue(summary);
  vi.mocked(api.alerts).mockResolvedValue({ items: [errors, disk], next: "page-2" });
  localStorage.clear();
  // Advanced is a superset; the Simple view has its own tests below.
  localStorage.setItem("veyra.view", "advanced");
});

describe("AlertsScreen", () => {
  it("counts the open alerts and the period in the chosen environment's storm", async () => {
    vi.mocked(api.home).mockResolvedValue({ ...stormSnapshot, environments: [] });
    const { container } = renderAt("/alerts");

    expect(await screen.findByRole("heading", { level: 1, name: "Alerts" })).toBeVisible();
    expect(
      await screen.findByText("2 alerts are open. 3 alerts in the last 30 days; the median cleared in 18 min."),
    ).toBeVisible();
    expect(within(screen.getByRole("main")).getByText("1 critical, 1 warning, 0 advice")).toBeVisible();
    await waitFor(() => expect(container.querySelector(".shell")).toHaveClass("scene-storm"));
  });

  it("has the bar with its name and the view toggle", async () => {
    renderAt("/alerts");

    expect(await screen.findByRole("heading", { level: 1, name: "Alerts" })).toBeVisible();
    const trail = screen.getByRole("navigation", { name: "Where you are" });
    expect(within(trail).getByText("Alerts")).toHaveAttribute("aria-current", "page");
    expect(within(trail.parentElement as HTMLElement).getByRole("group", { name: "View" })).toBeInTheDocument();
    expect(screen.getAllByRole("group", { name: "View" })).toHaveLength(1);
  });

  it("explains the counts, the weather log, and the rules behind their question marks", async () => {
    const user = userEvent.setup();

    renderAt("/alerts");

    expect(await screen.findByRole("button", { name: "What Open means" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "What 30 days means" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "What Median means" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "What Weather log means" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "What Built-in rules means" })).toBeInTheDocument();
    // The question marks sit beside the headings, so the panels keep their names.
    expect(screen.getByRole("complementary", { name: "Built-in rules" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "What Median means" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/resolved/);
  });

  it("draws one day per cell with its worst weather and count, today last", async () => {
    renderAt("/alerts");

    const log = await screen.findByRole("region", { name: "Weather log · last 30 days" });
    const cells = within(log).getAllByRole("listitem");
    expect(cells).toHaveLength(30);
    expect(cells[29]).toHaveAccessibleName("2026-11-10: 2 alerts, worst critical");
    expect(cells[29]).toHaveTextContent("Now");
    expect(cells[4]).toHaveAccessibleName("2026-10-16: 1 alert, worst warning");
    expect(cells[0]).toHaveAccessibleName("2026-10-12: no alerts");
  });

  it("lists the alerts by day with what they say and links to their details", async () => {
    renderAt("/alerts");

    const today = await screen.findByRole("region", { name: "Today" });
    const links = within(today).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/alerts/alert-errors", "/alerts/alert-disk"]);
    expect(links[0]).toHaveTextContent("payments-gateway logs 21.6% errors");
    expect(links[1]).toHaveTextContent("Disk / on web-01 is full in 9 days");
    expect(links[1]).toHaveTextContent("Disk filling");
    expect(links[1]).toHaveTextContent("9 days");
  });

  it("filters by state, rule, and text through the API, and keeps the filters in the address", async () => {
    const user = userEvent.setup();
    renderAt("/alerts");
    await screen.findByRole("region", { name: "Today" });

    await user.click(screen.getByRole("button", { name: /^Open\s*\d/ }));
    await user.click(screen.getByRole("button", { name: /Disk filling/ }));
    await user.type(screen.getByRole("searchbox", { name: "Service, host, or disk" }), "web");

    await waitFor(() =>
      expect(api.alerts).toHaveBeenLastCalledWith(
        { days: 30, state: "open", rules: ["disk-filling"], text: "web", environment: null },
        null,
        expect.anything(),
      ),
    );
    expect(screen.getByRole("button", { name: /^Open\s*\d/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("AlertsScreen_LevelFilter_AsksTheServerForOneLevelIncludingAdvice", async () => {
    const user = userEvent.setup();
    renderAt("/alerts");
    await screen.findByRole("region", { name: "Today" });

    const levels = screen.getByRole("group", { name: "Level" });
    expect(
      within(levels)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Every level", "Critical", "Warning", "Advice"]);
    expect(within(levels).getByRole("button", { name: "Advice" })).toHaveAttribute(
      "title",
      "Advice: a recommendation. It is never sent and never counts against health.",
    );

    await user.click(within(levels).getByRole("button", { name: "Advice" }));

    await waitFor(() =>
      expect(api.alerts).toHaveBeenLastCalledWith(
        expect.objectContaining({ severity: "Advice" }),
        null,
        expect.anything(),
      ),
    );
    expect(within(levels).getByRole("button", { name: "Advice" })).toHaveAttribute("aria-pressed", "true");

    await user.click(within(levels).getByRole("button", { name: "Every level" }));

    await waitFor(() => expect(vi.mocked(api.alerts).mock.calls.at(-1)?.[0]).not.toHaveProperty("severity"));
  });

  it("loads older alerts on request", async () => {
    const user = userEvent.setup();
    vi.mocked(api.alerts).mockResolvedValueOnce({ items: [errors, disk], next: "page-2" });
    renderAt("/alerts");
    await screen.findByRole("region", { name: "Today" });
    vi.mocked(api.alerts).mockResolvedValueOnce({ items: [old], next: null });

    await user.click(screen.getByRole("button", { name: "Show older alerts" }));

    const october = await screen.findByRole("region", { name: "Oct 16" });
    expect(within(october).getByRole("link")).toHaveTextContent("billing-worker logged 1.3% errors");
    expect(api.alerts).toHaveBeenLastCalledWith(expect.objectContaining({ days: 30 }), "page-2");
    expect(screen.queryByRole("button", { name: "Show older alerts" })).not.toBeInTheDocument();
  });

  it("lists the built-in rules with their thresholds", async () => {
    renderAt("/alerts");

    const rules = await screen.findByRole("complementary", { name: "Built-in rules" });
    expect(rules).toHaveTextContent(
      "Full at the pace of the last day: advice within 14 days, warning within 3 days, critical within 1 day.",
    );
    expect(rules).toHaveTextContent("p95 of a service's requests over 5 minutes: warning 1 s, critical 3 s.");
    expect(rules).toHaveTextContent("Switched off for this installation.");
    expect(within(rules).queryByRole("link", { name: "Change them in Settings" })).not.toBeInTheDocument();
  });

  it("lets an Admin go from the rules to where their thresholds are changed", async () => {
    vi.mocked(api.currentSession).mockResolvedValue({ ...viewer, role: "Admin" });
    renderAt("/alerts");

    const rules = await screen.findByRole("complementary", { name: "Built-in rules" });

    expect(within(rules).getByRole("link", { name: "Change them in Settings" })).toHaveAttribute(
      "href",
      "/settings?section=Rules",
    );
  });

  it("is in the main navigation", async () => {
    renderAt("/alerts");

    expect(await screen.findByRole("link", { name: "Alerts" })).toHaveAttribute("aria-current", "page");
  });

  it("keeps to the headline, the state, and the list in the Simple view", async () => {
    localStorage.setItem("veyra.view", "simple");
    renderAt("/alerts");

    expect(await screen.findByRole("region", { name: "Alert list" })).toBeVisible();
    expect(screen.getByRole("group", { name: "State" })).toBeVisible();
    expect(screen.queryByRole("group", { name: "Rules" })).not.toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Built-in rules" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Weather log/ })).not.toBeInTheDocument();
  });

  it("opens a day's alerts from its cell, asks the server for that day, and clears it with the chip (ADR 0058)", async () => {
    const user = userEvent.setup();
    renderAt("/alerts?state=open");

    const log = await screen.findByRole("region", { name: "Weather log · last 30 days" });
    const today = within(log).getByRole("link", { name: /^2026-11-10: 2 alerts, worst critical/ });
    expect(today).toHaveAttribute("href", "/alerts?state=open&day=2026-11-10");
    expect(within(log).getAllByRole("link")).toHaveLength(2);
    expectNoDeadMarks(log);

    await user.click(today);

    await waitFor(() =>
      expect(api.alerts).toHaveBeenLastCalledWith(
        expect.objectContaining({ state: "open", day: "2026-11-10" }),
        null,
        expect.anything(),
      ),
    );
    expect(within(log).getAllByRole("listitem")[29]).toHaveAttribute("aria-current", "date");

    await user.click(screen.getByRole("button", { name: "Clear the pick Tue, Nov 10 · 2 opened that day" }));
    await waitFor(() =>
      expect(api.alerts).toHaveBeenLastCalledWith(
        { days: 30, state: "open", rules: [], text: "", environment: null },
        null,
        expect.anything(),
      ),
    );
  });

  it("lists the alerts a count stands for, and leads each rule to its page", async () => {
    const user = userEvent.setup();
    renderAt("/alerts");

    await user.click(await screen.findByRole("button", { name: "Open" }));
    await waitFor(() =>
      expect(api.alerts).toHaveBeenLastCalledWith(expect.objectContaining({ state: "open" }), null, expect.anything()),
    );

    const rules = screen.getByRole("complementary", { name: "Built-in rules" });
    expect(within(rules).getByRole("link", { name: "Disk filling" })).toHaveAttribute(
      "href",
      "/alerts/rules/disk-filling",
    );
  });

  it("asks the server for the newest five in the Simple view", async () => {
    localStorage.setItem("veyra.view", "simple");
    renderAt("/alerts");

    await waitFor(() =>
      expect(api.alerts).toHaveBeenCalledWith(expect.objectContaining({ limit: 5 }), null, expect.anything()),
    );
  });

  it("shows a rule filter that is in use, even in the Simple view", async () => {
    localStorage.setItem("veyra.view", "simple");
    renderAt("/alerts?rule=disk-space");

    expect(await screen.findByRole("group", { name: "Rules" })).toBeVisible();
  });

  it("clears the picked day when a figure is chosen, so the list is what the figure counts", async () => {
    const user = userEvent.setup();
    renderAt("/alerts?day=2026-11-10");
    await waitFor(() =>
      expect(api.alerts).toHaveBeenLastCalledWith(
        expect.objectContaining({ day: "2026-11-10" }),
        null,
        expect.anything(),
      ),
    );

    await user.click(await screen.findByRole("button", { name: "Open" }));

    await waitFor(() => expect(vi.mocked(api.alerts).mock.lastCall?.[0]).toMatchObject({ state: "open" }));
    expect(vi.mocked(api.alerts).mock.lastCall?.[0]).not.toHaveProperty("day");
    expect(screen.queryByRole("button", { name: /^Clear the pick/ })).not.toBeInTheDocument();
  });

  it("pages no further in the Simple view and offers the Advanced view for the rest", async () => {
    const user = userEvent.setup();
    localStorage.setItem("veyra.view", "simple");
    vi.mocked(api.alerts).mockResolvedValue({ items: [errors, disk], next: "page-2" });
    renderAt("/alerts");

    const more = await screen.findByRole("button", { name: "All of them in the Advanced view" });
    expect(screen.queryByRole("button", { name: "Show older alerts" })).not.toBeInTheDocument();

    await user.click(more);

    expect(await screen.findByRole("button", { name: "Show older alerts" })).toBeVisible();
  });
});
