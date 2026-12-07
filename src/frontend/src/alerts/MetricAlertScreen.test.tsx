import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { App } from "../app/App";
import { SessionProvider } from "../session/SessionProvider";
import { expectNoDeadMarks } from "../ui/instruments";
import { openDiskFilling, resolvedLatency } from "./testAlerts";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      setupStatus: vi.fn(),
      currentSession: vi.fn(),
      signOut: vi.fn(),
      alert: vi.fn(),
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
  localStorage.clear();
  // Advanced is a superset; the Simple view has its own tests below.
  localStorage.setItem("veyra.view", "advanced");
});

describe("AlertScreen for a disk alert", () => {
  it("says when the disk is full, how fast it grows, and how it clears", async () => {
    vi.mocked(api.alert).mockResolvedValue(openDiskFilling);

    renderAt(`/alerts/${openDiskFilling.id}`);

    expect(await screen.findByRole("heading", { level: 1, name: "Disk / on web-01 is full in 9 days" })).toBeVisible();
    expect(screen.getByText("Open for 4 h 14 min · warning")).toBeVisible();
    expect(screen.getByText(/grows 1.5 points a day and is 86% used now/)).toBeVisible();
    expect(screen.getByText(/clears once the forecast is beyond 21 days/)).toBeVisible();
  });

  it("shows the forecast, the disk's figures, the host's disks, and the way to its metrics", async () => {
    vi.mocked(api.alert).mockResolvedValue(openDiskFilling);

    renderAt(`/alerts/${openDiskFilling.id}`);

    const facts = await screen.findByText("Full in");
    expect(facts.closest(".fact")).toHaveTextContent("9 days");
    expect(screen.getByText("In use").closest(".fact")).toHaveTextContent("86%");
    expect(screen.getByText("full Nov 19")).toBeInTheDocument();
    const disks = screen.getByRole("region", { name: "Disks of web-01" });
    const bars = within(disks).getAllByRole("listitem");
    expect(bars.map((item) => item.getAttribute("aria-label"))).toEqual([
      expect.stringMatching(/^\/ · this alert.*86%/),
      expect.stringMatching(/^\/var\/log.*34%/),
      expect.stringMatching(/^\/boot.*22%/),
    ]);
    expect(within(disks).getAllByRole("link")[0]).toHaveAttribute("href", "/hosts/web-01/resources");
    expectNoDeadMarks(disks);
    expect(screen.getByRole("link", { name: "Open web-01's metrics" })).toHaveAttribute("href", "/hosts/web-01");
    expect(screen.queryByRole("region", { name: /Most frequent errors/ })).not.toBeInTheDocument();
  });

  it("explains the disk chart and the host's disks behind their question marks", async () => {
    const user = userEvent.setup();
    vi.mocked(api.alert).mockResolvedValue(openDiskFilling);

    renderAt(`/alerts/${openDiskFilling.id}`);

    expect(await screen.findByRole("button", { name: "What Disk in use means" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Disks of web-01" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "What Disks of web-01 means" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/every disk of the host/i);
  });
});

describe("AlertScreen for a latency alert", () => {
  it("says it is back, how bad it got, and which routes were slow", async () => {
    vi.mocked(api.alert).mockResolvedValue(resolvedLatency);

    renderAt(`/alerts/${resolvedLatency.id}`);

    expect(await screen.findByRole("heading", { level: 1, name: "checkout-web is back to p95 420 ms" })).toBeVisible();
    expect(screen.getByText("Resolved · was critical · lasted 25 min")).toBeVisible();
    expect(
      screen.getByText(/went above 1 s at 21:40 and above 3 s at 21:47\. It cleared at 22:05, below 800 ms/),
    ).toBeVisible();
    expect(screen.getByText("Peak").closest(".fact")).toHaveTextContent("3.4 s");
    const routes = screen.getByRole("table");
    expect(
      within(routes)
        .getAllByRole("row")
        .slice(1)
        .map((row) => row.textContent),
    ).toEqual(["POST /cart/checkout414.1 s0.8%", "GET /cart961.6 s0.1%", "/products/{id}210380 ms0%"]);
    expect(within(routes).getByRole("link", { name: /^POST \/cart\/checkout/ })).toHaveAttribute(
      "href",
      "/services/checkout-web/routes/POST%20%2Fcart%2Fcheckout",
    );
    expectNoDeadMarks(routes.closest("[data-instrument]") as HTMLElement);
    expect(screen.getByRole("link", { name: "Open checkout-web's metrics" })).toHaveAttribute(
      "href",
      "/services/checkout-web",
    );
    expect(screen.getByRole("img", { name: /^Request duration: p95/ })).toBeInTheDocument();
  });

  it("opens a route's own page keeping the range in the address", async () => {
    vi.mocked(api.alert).mockResolvedValue(resolvedLatency);

    renderAt(`/alerts/${resolvedLatency.id}?range=7d`);

    const routes = await screen.findByRole("table");
    expect(within(routes).getByRole("link", { name: /^POST \/cart\/checkout/ })).toHaveAttribute(
      "href",
      "/services/checkout-web/routes/POST%20%2Fcart%2Fcheckout?range=7d",
    );
  });

  it("explains the request durations and the slowest routes behind their question marks", async () => {
    const user = userEvent.setup();
    vi.mocked(api.alert).mockResolvedValue(resolvedLatency);

    renderAt(`/alerts/${resolvedLatency.id}`);

    expect(await screen.findByRole("button", { name: "What Request duration means" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "What Slowest routes means" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/slowest first/i);
  });
});
