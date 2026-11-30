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
});
