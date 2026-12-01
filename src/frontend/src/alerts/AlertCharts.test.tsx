import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { setDisplayZone } from "../time/zone";
import { isErrorRate } from "./alertFormat";
import { DiskChart } from "./DiskChart";
import { ErrorRateChart } from "./ErrorRateChart";
import { LatencyChart } from "./LatencyChart";
import { openDiskFilling, openWarning, resolvedLatency } from "./testAlerts";

beforeEach(() => {
  setDisplayZone("UTC");
});

describe("alert charts", () => {
  it("ErrorRateChart_Keyboard_ReadsTheRateAndRecordsOfEachMoment", () => {
    if (!isErrorRate(openWarning)) {
      throw new Error("openWarning is an error-rate alert");
    }

    render(<ErrorRateChart alert={openWarning} />);
    const chart = screen.getByLabelText("Error rate: use the arrow keys to read each moment");

    // Focus starts at the latest point; Home goes to the first.
    fireEvent.focus(chart);
    const last = openWarning.series.points.at(-1);
    expect(screen.getByRole("status")).toHaveTextContent("07:34");
    expect(screen.getByRole("status")).toHaveTextContent(`records${last?.total ?? 0}`);

    fireEvent.keyDown(chart, { key: "Home" });
    expect(screen.getByRole("status")).toHaveTextContent(openWarning.series.points[0]?.at.slice(11, 16) ?? "");
    expect(screen.getByRole("status")).toHaveTextContent("error rate");

    fireEvent.keyDown(chart, { key: "Escape" });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("LatencyChart_Keyboard_ReadsThePercentilesAndRequests", () => {
    const latency = resolvedLatency.latency;

    if (!latency) {
      throw new Error("resolvedLatency has request durations");
    }

    render(<LatencyChart alert={resolvedLatency} latency={latency} />);
    fireEvent.focus(screen.getByLabelText("Request duration: use the arrow keys to read each moment"));

    const tip = screen.getByRole("status");
    expect(tip).toHaveTextContent("p95");
    expect(tip).toHaveTextContent("p50");
    expect(tip).toHaveTextContent("requests");
  });

  it("DiskChart_Keyboard_ReadsTheShareInUse", () => {
    const disk = openDiskFilling.disk;

    if (!disk) {
      throw new Error("openDiskFilling has a disk");
    }

    render(<DiskChart alert={openDiskFilling} disk={disk} />);
    fireEvent.focus(screen.getByLabelText(`Disk ${disk.mountpoint} in use: use the arrow keys to read each moment`));

    expect(screen.getByRole("status")).toHaveTextContent("in use");
  });
  it("LatencyChart_AlertBeforeTheRange_DrawsNothingOfItOutsideThePlot", () => {
    const latency = resolvedLatency.latency;

    if (!latency) {
      throw new Error("resolvedLatency has request durations");
    }

    // Open and resolved the day before the chart's range, as when the range moved on after the alert.
    const earlier = { ...resolvedLatency, openedAt: "2026-11-08T21:40:00Z", resolvedAt: "2026-11-08T22:05:00Z" };
    const { container } = render(<LatencyChart alert={earlier} latency={latency} />);

    expect(container.querySelector(".episode")).toBeNull();
    expect(container.querySelector(".marker")).toBeNull();
  });

  it("LatencyChart_AlertOpenedBeforeTheRange_StartsItsBandAtThePlot", () => {
    const latency = resolvedLatency.latency;

    if (!latency) {
      throw new Error("resolvedLatency has request durations");
    }

    const longer = { ...resolvedLatency, openedAt: "2026-11-09T20:40:00Z" };
    const { container } = render(<LatencyChart alert={longer} latency={latency} />);
    const band = container.querySelector(".episode");

    expect(Number(band?.getAttribute("x"))).toBe(50);
    expect(container.querySelector(".marker.caution")).toBeNull();
    expect(container.querySelector(".marker.resolved")).not.toBeNull();
  });

  it("ErrorRateChart_AlertOpenedBeforeTheRange_StartsItsBandAtThePlot", () => {
    if (!isErrorRate(openWarning)) {
      throw new Error("openWarning is an error-rate alert");
    }

    const longer = {
      ...openWarning,
      openedAt: "2026-11-09T06:58:00Z",
      events: openWarning.events.map((event, index) =>
        index === 0 ? { ...event, at: "2026-11-09T06:58:00Z" } : event,
      ),
    };
    const { container } = render(<ErrorRateChart alert={longer} />);
    const band = container.querySelector(".episode");
    const width = 900 - Number(band?.getAttribute("x"));

    expect(Number(band?.getAttribute("x"))).toBe(44);
    expect(Number(band?.getAttribute("width"))).toBeLessThanOrEqual(width);
    expect(container.querySelectorAll(".marker")).toHaveLength(
      openWarning.events.filter((e) => e.kind !== "Eased").length - 1,
    );
  });

  it("DiskChart_AlertOpenedBeforeTheRange_DrawsNoOpenedMarker", () => {
    const disk = openDiskFilling.disk;

    if (!disk) {
      throw new Error("openDiskFilling has a disk");
    }

    const longer = { ...openDiskFilling, openedAt: "2026-11-01T03:20:00Z" };
    const { container } = render(<DiskChart alert={longer} disk={disk} />);

    expect(container.querySelector(".marker")).toBeNull();
  });
});
