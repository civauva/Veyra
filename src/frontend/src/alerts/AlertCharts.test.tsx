import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";

import { setDisplayZone } from "../time/zone";
import { expectNoDeadMarks } from "../ui/instruments";
import { isErrorRate, type ErrorRateAlert } from "./alertFormat";
import { DiskChart } from "./DiskChart";
import { ErrorRateChart } from "./ErrorRateChart";
import { LatencyChart } from "./LatencyChart";
import { openDiskFilling, openCritical, resolvedLatency } from "./testAlerts";

beforeEach(() => {
  setDisplayZone("UTC");
});

/** The error-rate alert of the tests, with its series. */
function errorRate(): ErrorRateAlert {
  if (!isErrorRate(openCritical)) {
    throw new Error("openCritical is an error-rate alert");
  }

  return openCritical;
}

/** The address the router is at, for a test to read after Enter opens a moment. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}`}</p>;
}

/** The query and window an Explore address carries. */
function explored(href: string | null) {
  const address = href ?? "";
  const params = new URLSearchParams(address.slice(address.indexOf("?") + 1));

  return {
    path: address.slice(0, address.indexOf("?")),
    q: params.get("q"),
    from: params.get("from"),
    to: params.get("to"),
  };
}

describe("alert charts on the shared time chart (ADR 0058)", () => {
  it("ErrorRateChart_MomentOpened_OpensTheErrorsOfTheWindowTheRuleMeasuredThen", () => {
    const alert = errorRate();
    const last = alert.series.points.at(-1)?.at ?? "";
    render(
      <MemoryRouter>
        <ErrorRateChart alert={alert} />
        <Where />
      </MemoryRouter>,
    );
    const chart = screen.getByRole("application", { name: "Error rate: use the arrow keys to read each moment" });

    // Focus starts at the latest point; its rate is of the rule's window that ends there.
    fireEvent.focus(chart);
    fireEvent.keyDown(chart, { key: "Enter" });

    const opened = explored(screen.getByTestId("address").textContent);
    expect(opened.path).toBe("/explore/logs");
    expect(opened.q).toBe("service:payments-gateway env:production level>=error");
    expect(Date.parse(opened.to ?? "")).toBe(Date.parse(last));
    expect(Date.parse(opened.to ?? "") - Date.parse(opened.from ?? "")).toBe(alert.windowSeconds * 1000);
  });

  it("LatencyChart_MomentOpened_OpensTheSlowestTracesOfItsMinuteFirst", () => {
    const latency = resolvedLatency.latency;

    if (!latency) {
      throw new Error("resolvedLatency has request durations");
    }

    render(
      <MemoryRouter>
        <LatencyChart alert={resolvedLatency} latency={latency} />
        <Where />
      </MemoryRouter>,
    );
    const chart = screen.getByRole("application", { name: /^Request duration: use the arrow keys/ });

    fireEvent.focus(chart);
    expect(screen.getByRole("status")).toHaveTextContent("Click for its slowest traces in Explore");
    fireEvent.keyDown(chart, { key: "Enter" });

    const address = screen.getByTestId("address").textContent ?? "";
    expect(explored(address).path).toBe("/explore/traces");
    expect(new URLSearchParams(address.slice(address.indexOf("?") + 1)).get("order")).toBe("-duration");
  });

  it("ErrorRateChart_Keyboard_ReadsTheRateAndTheLevelsAndSaysAClickOpensItsErrors", () => {
    const alert = errorRate();
    const { container } = render(
      <MemoryRouter>
        <ErrorRateChart alert={alert} />
      </MemoryRouter>,
    );
    const chart = screen.getByRole("application", { name: "Error rate: use the arrow keys to read each moment" });

    // Focus starts at the latest point; Home goes to the first.
    fireEvent.focus(chart);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("07:34");
    expect(status).toHaveTextContent("error rate");
    // The levels are zones on the chart, not values of a moment (VEY-236).
    expect(status).not.toHaveTextContent("critical");
    expect(status).toHaveTextContent("Click for its errors in Explore");

    fireEvent.keyDown(chart, { key: "Home" });
    expect(screen.getByRole("status")).toHaveTextContent(alert.series.points[0]?.at.slice(11, 16) ?? "");

    fireEvent.keyDown(chart, { key: "Escape" });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expectNoDeadMarks(container);
  });

  it("ErrorRateChart_RecordBars_OpenTheRecordsOfTheirMinuteInExplore", () => {
    const alert = errorRate();
    const point = alert.series.points.find((one) => one.total > 0);
    render(
      <MemoryRouter>
        <ErrorRateChart alert={alert} />
      </MemoryRouter>,
    );

    // Bars without records lead nowhere, so the first link is the first point with records.
    const bars = screen.getAllByRole("link", { name: /errors .*other records/ });
    const bar = explored(bars[0]?.getAttribute("href") ?? null);

    expect(bar.path).toBe("/explore/logs");
    expect(bar.q).toBe("service:payments-gateway env:production");
    expect(Date.parse(bar.to ?? "")).toBe(Date.parse(point?.at ?? ""));
    expect(Date.parse(bar.to ?? "") - Date.parse(bar.from ?? "")).toBe(alert.series.bucketSeconds * 1000);
  });

  it("ErrorRateChart_Changes_AreMarkedAndOpenTheErrorsOfTheirMinute", () => {
    const alert = errorRate();
    const { container } = render(
      <MemoryRouter>
        <ErrorRateChart alert={alert} />
      </MemoryRouter>,
    );

    // It rose to critical three minutes after it opened: one mark says both, so their labels do not cover each other.
    const opened = explored(screen.getByRole("link", { name: /^opened · critical at 06:58/ }).getAttribute("href"));
    expect(opened.q).toBe("service:payments-gateway env:production level>=error");
    expect(opened.from).toBe("2026-11-10T06:57:00.000Z");
    expect(screen.getByRole("link", { name: /^peak .* at 07:12/ })).toBeInTheDocument();
    expect(container.querySelector(".ins-shade")).not.toBeNull();
    expect(
      screen.getByRole("img", { name: /Since the alert opened from 06:58 to 07:34\. warning 1%\. critical 5%\.$/ }),
    ).toBeInTheDocument();
  });

  it("ErrorRateChart_ChangeLabel_OpensItsOwnLeadNotTheMomentUnderIt", async () => {
    const user = userEvent.setup();
    const alert = errorRate();
    render(
      <MemoryRouter>
        <ErrorRateChart alert={alert} />
        <Where />
      </MemoryRouter>,
    );
    const label = screen.getByRole("link", { name: /^opened · critical at 06:58/ });
    const own = label.getAttribute("href");

    // A click on the label opens the errors of its minute, not the moment of the chart under it.
    await user.click(label);
    expect(screen.getByTestId("address")).toHaveTextContent(own ?? "");

    // Enter on the focused label does the same, not the last moment the plot's keyboard holds.
    const peak = screen.getByRole("link", { name: /^peak .* at 07:12/ });
    peak.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("address")).toHaveTextContent(peak.getAttribute("href") ?? "");
  });

  it("ErrorRateChart_AlertOpenedBeforeTheRange_ShadesFromThePlotAndMarksNoOpening", () => {
    const alert = errorRate();
    const longer = {
      ...alert,
      openedAt: "2026-11-09T06:58:00Z",
      events: alert.events.map((event, index) => (index === 0 ? { ...event, at: "2026-11-09T06:58:00Z" } : event)),
    };
    const { container } = render(
      <MemoryRouter>
        <ErrorRateChart alert={longer} />
      </MemoryRouter>,
    );

    expect(Number(container.querySelector(".ins-shade")?.getAttribute("x"))).toBe(48);
    expect(screen.queryByRole("link", { name: /^opened at/ })).toBeNull();
  });

  it("LatencyChart_Keyboard_ReadsThePercentilesAndOpensTheTracesOfTheMinute", () => {
    const latency = resolvedLatency.latency;

    if (!latency) {
      throw new Error("resolvedLatency has request durations");
    }

    const { container } = render(
      <MemoryRouter>
        <LatencyChart alert={resolvedLatency} latency={latency} />
      </MemoryRouter>,
    );
    fireEvent.focus(screen.getByRole("application", { name: /^Request duration: use the arrow keys/ }));

    const tip = screen.getByRole("status");
    expect(tip).toHaveTextContent("p95");
    expect(tip).toHaveTextContent("p50");
    expect(tip).not.toHaveTextContent("warning");

    const resolved = explored(screen.getByRole("link", { name: /^resolved at 22:05/ }).getAttribute("href"));
    expect(resolved.path).toBe("/explore/traces");
    expect(resolved.q).toContain("service:checkout-web");
    expectNoDeadMarks(container);
  });

  it("LatencyChart_AlertBeforeTheRange_DrawsNothingOfIt", () => {
    const latency = resolvedLatency.latency;

    if (!latency) {
      throw new Error("resolvedLatency has request durations");
    }

    // Open and resolved the day before the chart's range, as when the range moved on after the alert.
    const earlier = {
      ...resolvedLatency,
      openedAt: "2026-11-08T21:40:00Z",
      resolvedAt: "2026-11-08T22:05:00Z",
      peakAt: "2026-11-08T21:52:00Z",
      events: resolvedLatency.events.map((event) => ({ ...event, at: event.at.replace("11-09", "11-08") })),
    };
    const { container } = render(
      <MemoryRouter>
        <LatencyChart alert={earlier} latency={latency} />
      </MemoryRouter>,
    );

    expect(container.querySelector(".ins-shade")).toBeNull();
    expect(container.querySelectorAll("[data-mark=change]")).toHaveLength(0);
  });

  it("DiskChart_Filling_ReadsTheShareInUseAndDrawsTheForecastToFull", () => {
    const disk = openDiskFilling.disk;

    if (!disk) {
      throw new Error("openDiskFilling has a disk");
    }

    const { container } = render(
      <MemoryRouter>
        <DiskChart alert={openDiskFilling} disk={disk} />
      </MemoryRouter>,
    );
    const chart = screen.getByRole("application", {
      name: `Disk ${disk.mountpoint} in use: use the arrow keys to read each moment`,
    });

    fireEvent.focus(chart);
    fireEvent.keyDown(chart, { key: "Home" });
    expect(screen.getByRole("status")).toHaveTextContent("in use");
    expect(screen.getByRole("status")).toHaveTextContent("Click for the host's resources then");
    expect(screen.getByText(/^full /)).toBeInTheDocument();
    expect(screen.getAllByText("forecast").length).toBeGreaterThan(0);
    expectNoDeadMarks(container);
  });

  it("DiskChart_AlertOpenedBeforeTheRange_MarksNoOpening", () => {
    const disk = openDiskFilling.disk;

    if (!disk) {
      throw new Error("openDiskFilling has a disk");
    }

    const longer = {
      ...openDiskFilling,
      openedAt: "2026-11-01T03:20:00Z",
      events: openDiskFilling.events.map((event, index) =>
        index === 0 ? { ...event, at: "2026-11-01T03:20:00Z" } : event,
      ),
    };
    render(
      <MemoryRouter>
        <DiskChart alert={longer} disk={disk} />
      </MemoryRouter>,
    );

    expect(screen.queryByRole("link", { name: /^opened at/ })).toBeNull();
  });
});
