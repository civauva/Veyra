import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { expectNoDeadMarks } from "./deadMarks";
import { TimeChart, type TimePoint, type TimeSeries } from "./TimeChart";

/** A series of the given values, a minute apart from 10:00 UTC. */
function seriesOf(name: string, values: (number | null)[], color = "red"): TimeSeries {
  return {
    name,
    color,
    points: values.map((value, index) => ({ at: new Date(Date.UTC(2026, 10, 26, 10, index)).toISOString(), value })),
  };
}

/** The address the router is at, for a test to read after a mark opens. */
function Where() {
  const location = useLocation();

  return <p data-testid="address">{`${location.pathname}${location.search}`}</p>;
}

describe("TimeChart", () => {
  it("TimeChart_SeriesOnTheRight_HasItsOwnScaleAndReadsInItsOwnUnit", () => {
    render(
      <MemoryRouter>
        <TimeChart
          title="Performance"
          format={(value) => `${Math.round(value * 100)}%`}
          series={[
            seriesOf("CPU", [0.02, 0.04, 0.08]),
            { ...seriesOf("Waits", [10, 40, 19]), right: { format: (value) => `${Math.round(value)} ms/s` } },
          ]}
        />
      </MemoryRouter>,
    );

    // The left scale fits CPU alone, the right one the waits.
    expect(screen.getByText("10%")).toBeInTheDocument();
    expect(screen.getByText("50 ms/s")).toBeInTheDocument();

    const plot = screen.getByRole("application", { name: /^Performance/ });
    fireEvent.focus(plot);
    const tip = screen.getByRole("status");
    expect(within(tip).getByText("8%")).toBeInTheDocument();
    expect(within(tip).getByText("19 ms/s")).toBeInTheDocument();
  });

  it("TimeChart_FilledSeriesWithAGap_FillsEachRunAloneNeverAcrossTheGap", () => {
    const { container } = render(
      <MemoryRouter>
        <TimeChart
          title="CPU"
          format={(value) => `${value}`}
          series={[{ ...seriesOf("CPU", [1, 2, null, null, 3, 4]), filled: true }]}
        />
      </MemoryRouter>,
    );

    const fill = [...container.querySelectorAll("path")].find((path) => path.getAttribute("fill")?.startsWith("url("));
    // One closed shape per run of values, so nothing is drawn where there was no data.
    expect(fill?.getAttribute("d")?.match(/Z/g)).toHaveLength(2);
  });

  it("TimeChart_Keyboard_ReadsEachMomentAndSaysWhatAClickOpens", () => {
    render(
      <MemoryRouter>
        <TimeChart
          title="Requests"
          format={(value) => `${value} req`}
          series={[seriesOf("Requests", [10, 20, 30]), seriesOf("Errors", [1, null, 3])]}
          moment={(moment) => ({ href: `/logs?at=${moment.at}`, says: "Click to list them" })}
        />
        <Where />
      </MemoryRouter>,
    );

    const plot = screen.getByRole("application", { name: "Requests: use the arrow keys to read each moment" });
    fireEvent.focus(plot);
    let tip = screen.getByRole("status");
    expect(within(tip).getByText("30 req")).toBeInTheDocument();
    expect(tip).toHaveTextContent("Click to list them · Enter opens");

    fireEvent.keyDown(plot, { key: "ArrowLeft" });
    tip = screen.getByRole("status");
    expect(within(tip).getByText("20 req")).toBeInTheDocument();
    expect(within(tip).getByText("no data")).toBeInTheDocument();

    fireEvent.keyDown(plot, { key: "Enter" });
    expect(screen.getByTestId("address")).toHaveTextContent("/logs?at=2026-11-26T10:01:00.000Z");

    fireEvent.keyDown(plot, { key: "Escape" });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("TimeChart_MomentsWithoutLead_ShowValuesButSayNothingOpens", () => {
    render(<TimeChart title="CPU" format={String} series={[seriesOf("CPU", [1, 2])]} />);

    fireEvent.focus(screen.getByRole("application", { name: /CPU/ }));

    expect(screen.getByRole("status")).not.toHaveTextContent("Enter opens");
  });

  it("TimeChart_Bars_AreMarksThatLeadAndNoneIsDead", () => {
    const opened = vi.fn();
    const { container } = render(
      <TimeChart
        title="Records"
        kind="bars"
        format={String}
        series={[seriesOf("Records", [4, 0, 6]), seriesOf("Errors", [1, 0, 2])]}
        moment={(moment) =>
          moment.index === 1 ? null : { onOpen: () => opened(moment.at), says: "Click to list them" }
        }
      />,
    );

    const bars = container.querySelectorAll("[data-mark=bar]");
    expect(bars).toHaveLength(3);
    expect(bars[1]).toHaveAttribute("data-lead", "none");
    expect(bars[1]).not.toHaveAttribute("tabindex");
    expectNoDeadMarks(container);

    fireEvent.click(screen.getByRole("button", { name: /^\d\d:02: Records 6, Errors 2\. Click to list them$/ }));
    expect(opened).toHaveBeenCalledWith("2026-11-26T10:02:00.000Z");
  });

  it("TimeChart_BarWordsAndColours_NameEachMomentAndTintItsValue", () => {
    const records = seriesOf("Records", [10, 20], "rgb(10, 10, 10)");
    // The second moment is tinted by what happened then, as an hour by its weather.
    records.points[1] = { ...(records.points[1] as TimePoint), color: "rgb(200, 150, 0)" };
    const { container } = render(
      <MemoryRouter>
        <TimeChart
          title="Records an hour"
          kind="bars"
          format={(value) => String(value)}
          series={[records]}
          moment={(moment) => ({ href: `/logs?at=${moment.at}`, says: "Click to read its logs" })}
          momentWords={(moment) => (moment.index === 1 ? "Now: 20 records" : `${moment.values[0]?.value} records`)}
        />
      </MemoryRouter>,
    );

    const bars = container.querySelectorAll("[data-mark=bar]");
    expect(bars[1]).toHaveAccessibleName("Now: 20 records. Click to read its logs");
    expect(bars[0]?.querySelector("rect:not(.ins-hit)")).toHaveStyle({ fill: "rgb(10, 10, 10)" });
    expect(bars[1]?.querySelector("rect:not(.ins-hit)")).toHaveStyle({ fill: "rgb(200, 150, 0)" });

    const plot = screen.getByRole("application");
    fireEvent.focus(plot);
    expect(within(plot).getByRole("status")).toHaveTextContent(/^Now: 20 records/);
  });

  it("TimeChart_Drag_PicksAWindowWithoutOpeningAnything", () => {
    const picked = vi.fn();
    const opened = vi.fn();
    render(
      <TimeChart
        title="Requests"
        format={String}
        series={[seriesOf("Requests", [1, 2, 3, 4, 5, 6, 7])]}
        moment={() => ({ onOpen: opened, says: "Click to list them" })}
        onPick={picked}
      />,
    );

    const plot = screen.getByRole("application", { name: /Requests/ });
    // The plot is 600 pixels wide in a test: moments sit 0 to 6 from 48 to 592 pixels, about 91 pixels apart.
    fireEvent.pointerDown(plot, { clientX: 140, button: 0, pointerId: 1 });
    fireEvent.pointerMove(plot, { clientX: 320, pointerId: 1 });
    fireEvent.pointerUp(plot, { clientX: 320, pointerId: 1 });
    fireEvent.click(plot, { clientX: 320 });

    expect(picked).toHaveBeenCalledWith({ from: "2026-11-26T10:01:00.000Z", to: "2026-11-26T10:04:00.000Z" });
    expect(opened).not.toHaveBeenCalled();
  });

  it("TimeChart_Shade_DrawsAWindowThatTakesNoClick", () => {
    const { container } = render(
      <MemoryRouter>
        <TimeChart
          title="Error rate"
          format={String}
          series={[seriesOf("rate", [1, 2, 3])]}
          shade={{ from: "2026-11-26T10:01:00.000Z", to: "2026-11-26T10:02:00.000Z", label: "open" }}
        />
      </MemoryRouter>,
    );

    const shade = container.querySelector(".ins-shade");
    expect(shade).not.toBeNull();
    // A shape inside the chart's picture is never read out; the picture's own name says the window.
    expect(shade).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("img", { name: "Error rate: rate 3. open from 10:01 to 10:02." })).toBeInTheDocument();
    expect(container.querySelector(".ins-picked")).toBeNull();
    expectNoDeadMarks(container);
  });

  it("TimeChart_Lines_AreSmoothCurves", () => {
    const { container } = render(
      <MemoryRouter>
        <TimeChart title="CPU" format={String} series={[seriesOf("CPU", [1, 4, 2, 5])]} />
      </MemoryRouter>,
    );

    const line = [...container.querySelectorAll("path")].find((path) => path.getAttribute("fill") === "none");
    expect(line?.getAttribute("d")).toMatch(/C/);
  });

  it("TimeChart_Guides_TintTheZoneFromEachLevelUpToTheNext", () => {
    const { container } = render(
      <MemoryRouter>
        <TimeChart
          title="Errors"
          format={String}
          series={[seriesOf("errors", [1, 2, 3])]}
          guides={[
            { value: 6, label: "critical 6", tone: "bad" },
            { value: 4, label: "warning 4", tone: "warn" },
          ]}
        />
      </MemoryRouter>,
    );

    const warn = container.querySelector(".ins-zone.warn");
    const bad = container.querySelector(".ins-zone.bad");
    expect(warn).toHaveAttribute("aria-hidden", "true");
    expect(bad).not.toBeNull();
    // The warning zone ends where the critical one starts, so the two never overlap.
    const warnTop = Number(warn?.getAttribute("y"));
    const badBottom = Number(bad?.getAttribute("y")) + Number(bad?.getAttribute("height"));
    expect(warnTop).toBeCloseTo(badBottom, 3);
    expect(Number(warn?.getAttribute("height"))).toBeGreaterThan(0);
  });

  it("TimeChart_Pointer_PutsTheReadoutBesideItAtItsHeight", () => {
    render(<TimeChart title="CPU" format={String} series={[seriesOf("CPU", [1, 2, 3])]} />);

    const plot = screen.getByRole("application", { name: "CPU: use the arrow keys to read each moment" });
    fireEvent.pointerMove(plot, { clientX: 300, clientY: 60 });

    // Not pinned to the top: the readout follows the pointer down the plot.
    expect(screen.getByRole("status").style.top).toBe("48px");
  });

  it("TimeChart_Events_AreOneLaneOfDotsThatOpenAndJoinTheReadout", async () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 10, 26, 10, minute)).toISOString();
    const { container } = render(
      <MemoryRouter>
        <TimeChart
          title="CPU"
          format={String}
          series={[seriesOf("CPU", [1, 2, 3])]}
          events={[
            {
              at: at(1),
              count: 3,
              tone: "bad",
              label: "3 issues",
              lead: { href: "/events?at=1", says: "Click for them" },
            },
          ]}
        />
        <Where />
      </MemoryRouter>,
    );

    const lane = screen.getByRole("list", { name: "Issues" });
    const dot = within(lane).getByRole("link", { name: /3 issues/ });
    expect(container.querySelector(".ins-changes")).toBeNull();

    const plot = screen.getByRole("application", { name: "CPU: use the arrow keys to read each moment" });
    fireEvent.focus(plot);
    fireEvent.keyDown(plot, { key: "ArrowLeft" });
    expect(screen.getByRole("status")).toHaveTextContent("3 issues");

    await userEvent.click(dot);
    expect(screen.getByTestId("address")).toHaveTextContent("/events?at=1");
    expectNoDeadMarks(container);
  });

  it("TimeChart_Zoom_KeysAndCtrlWheelAskForANarrowerOrWiderWindow", () => {
    const onZoom = vi.fn();
    render(
      <TimeChart title="CPU" format={String} series={[seriesOf("CPU", [1, 2, 3, 4, 5, 6, 7, 8, 9])]} onZoom={onZoom} />,
    );

    const plot = screen.getByRole("application", { name: "CPU: use the arrow keys to read each moment" });
    fireEvent.focus(plot);
    fireEvent.keyDown(plot, { key: "+" });
    const narrower = onZoom.mock.calls[0]?.[0] as { from: string; to: string };
    const span = (window: { from: string; to: string }) => Date.parse(window.to) - Date.parse(window.from);
    expect(span(narrower)).toBeLessThan(9 * 60_000);

    fireEvent.wheel(plot, { deltaY: 100, ctrlKey: true, clientX: 100 });
    const wider = onZoom.mock.calls[1]?.[0] as { from: string; to: string };
    expect(span(wider)).toBeGreaterThan(9 * 60_000);

    // A wheel without Ctrl scrolls the page as ever.
    fireEvent.wheel(plot, { deltaY: 100 });
    expect(onZoom).toHaveBeenCalledTimes(2);
  });

  it("TimeChart_GuideBelow_TintsDownToTheNextLowerLevel", () => {
    const { container } = render(
      <TimeChart
        title="Lines"
        format={String}
        series={[seriesOf("lines", [10, 20])]}
        guides={[
          { value: 5, label: "warning 5", tone: "warn", zone: "below" },
          { value: 2, label: "critical 2", tone: "bad", zone: "below" },
        ]}
      />,
    );

    const warn = container.querySelector(".ins-zone.warn");
    const bad = container.querySelector(".ins-zone.bad");
    // Warning runs from 5 down to 2, where critical starts and runs down to 0.
    expect(Number(warn?.getAttribute("y")) + Number(warn?.getAttribute("height"))).toBeCloseTo(
      Number(bad?.getAttribute("y")),
      3,
    );
    expect(Number(bad?.getAttribute("height"))).toBeGreaterThan(0);
  });

  it("TimeChart_ChangesCloseTogether_LabelsMoveApartAndStayInside", () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 10, 26, 10, minute)).toISOString();
    const { container } = render(
      <MemoryRouter>
        <TimeChart
          title="CPU"
          format={String}
          series={[seriesOf("CPU", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])]}
          changes={[
            { at: at(5), label: "critical" },
            { at: at(5), label: "peak 3.4 s" },
            { at: at(9), label: "resolved" },
          ]}
        />
      </MemoryRouter>,
    );

    const places = [...container.querySelectorAll<HTMLElement>(".ins-changes li")].map((one) =>
      Number.parseFloat(one.style.left),
    );
    // Two changes at the same minute: their labels sit side by side, not on top of each other.
    expect((places[1] as number) - (places[0] as number)).toBeGreaterThan(60);
    // The last stays inside the chart (600 px in tests) rather than running past its edge.
    expect(places[2]).toBeLessThanOrEqual(600 - 30);
  });

  it("TimeChart_GuidesCloseTogether_LabelsSitSideBySide", () => {
    const { container } = render(
      <TimeChart
        title="Errors"
        format={String}
        series={[seriesOf("errors", [0.3, 0.5])]}
        guides={[
          { value: 0.01, label: "warning 1%", tone: "warn" },
          { value: 0.05, label: "critical 5%", tone: "bad" },
        ]}
      />,
    );

    const [warning, critical] = [...container.querySelectorAll(".ins-guide-label")];
    // Too close to stack, so the higher one moves left of the lower one instead of covering it.
    expect(Number(critical?.getAttribute("x"))).toBeLessThan(Number(warning?.getAttribute("x")) - 50);
    expect(critical?.getAttribute("y")).toBe(warning?.getAttribute("y"));
  });

  it("TimeChart_Guide_DrawsALabelledLineInTheScaleAndSaysIt", () => {
    const { container } = render(
      <MemoryRouter>
        <TimeChart
          title="Lines"
          format={String}
          kind="bars"
          series={[seriesOf("lines", [1, 2, 3])]}
          guides={[{ value: 40, label: "threshold 40", tone: "bad" }]}
        />
      </MemoryRouter>,
    );

    const guide = container.querySelector(".ins-guide");
    expect(guide).not.toBeNull();
    expect(guide).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector(".ins-guide-label")?.textContent).toBe("threshold 40");
    // The scale reaches the line, so a quiet day still shows how far below it stayed.
    expect(container.querySelector(".chart-axis:not(.time)")?.textContent).not.toBe("");
    expect(screen.getByRole("img", { name: "Lines: lines 3. threshold 40." })).toBeInTheDocument();
    expectNoDeadMarks(container);
  });

  it("TimeChart_PickAndChanges_DrawThePickAndLinkTheChange", () => {
    const { container } = render(
      <MemoryRouter>
        <TimeChart
          title="Latency"
          format={String}
          series={[seriesOf("p95", [1, 2, 3])]}
          pick={{ from: "2026-11-26T10:00:00.000Z", to: "2026-11-26T10:01:00.000Z" }}
          changes={[
            {
              at: "2026-11-26T10:01:00.000Z",
              label: "v2.4.1",
              lead: { href: "/releases/v2.4.1", says: "Click to open it" },
            },
            { at: "2026-11-26T10:02:00.000Z", label: "deploy" },
          ]}
        />
      </MemoryRouter>,
    );

    expect(container.querySelector(".ins-picked")).not.toBeNull();
    expect(screen.getByRole("link", { name: /^v2\.4\.1 at \d\d:01\. Click to open it$/ })).toHaveAttribute(
      "href",
      "/releases/v2.4.1",
    );
    expect(screen.queryByRole("link", { name: /deploy/ })).toBeNull();
    expectNoDeadMarks(container);
  });

  it("TimeChart_ChangeWithOnOpen_OpensOnlyTheChangeByClickAndByEnter", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    const moment = vi.fn();
    render(
      <TimeChart
        title="Latency"
        format={String}
        series={[seriesOf("p95", [1, 2, 3])]}
        moment={() => ({ onOpen: moment, says: "Click to list them" })}
        changes={[
          { at: "2026-11-26T10:01:00.000Z", label: "deploy", lead: { onOpen: change, says: "Click to see it" } },
        ]}
      />,
    );
    const label = screen.getByRole("button", { name: /^deploy at/ });

    await user.click(label);
    label.focus();
    await user.keyboard("{Enter}");

    expect(change).toHaveBeenCalledTimes(2);
    expect(moment).not.toHaveBeenCalled();
  });

  it("TimeChart_Legend_DrawsEverySeriesAndTakesNoClick", () => {
    const { container } = render(
      <TimeChart
        title="Requests"
        format={String}
        series={[seriesOf("Requests", [1, 2]), seriesOf("Errors", [0, 1])]}
      />,
    );

    expect(screen.queryByRole("button", { name: /Errors/ })).toBeNull();
    expect(container.querySelectorAll("svg[role=img] path[stroke]")).toHaveLength(2);
    expectNoDeadMarks(container);
  });

  it("TimeChart_LegendLead_OpensTheSeriesAndLeavesTheOthersPlain", () => {
    const { container } = render(
      <MemoryRouter>
        <TimeChart
          title="Memory per program"
          format={(value) => `${value} MB`}
          series={[
            {
              ...seriesOf("postgres", [1, 2]),
              lead: { href: "/hosts/web-1/programs?program=postgres", says: "Show only it" },
            },
            seriesOf("nginx", [3, 4]),
          ]}
        />
        <Where />
      </MemoryRouter>,
    );

    const entry = screen.getByRole("link", { name: "postgres 2 MB. Show only it" });
    expect(entry).toHaveAttribute("data-mark", "legend");
    expect(screen.queryByRole("link", { name: /nginx/ })).toBeNull();
    expect(screen.getByText("nginx")).toBeInTheDocument();

    fireEvent.click(entry);
    expect(screen.getByTestId("address")).toHaveTextContent("/hosts/web-1/programs?program=postgres");
    expectNoDeadMarks(container);
  });

  it("TimeChart_LegendActionLead_IsAButton", () => {
    const onOpen = vi.fn();

    render(
      <TimeChart
        title="CPU"
        format={String}
        series={[{ ...seriesOf("user", [1, 2]), lead: { onOpen, says: "Show only it" } }]}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "user 2. Show only it" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("TimeChart_Tallest_GrowsWithTheWindowUpToItsLimit", () => {
    window.innerHeight = 2000;
    const { container } = render(
      <TimeChart title="Requests" format={String} height={170} tallest={400} series={[seriesOf("Requests", [1, 2])]} />,
    );

    expect(container.querySelector(".line-chart-plot")).toHaveStyle({ minHeight: "400px" });
    window.innerHeight = 768;
  });
});
