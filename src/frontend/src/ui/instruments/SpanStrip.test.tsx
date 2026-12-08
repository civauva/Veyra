import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { expectNoDeadMarks } from "./deadMarks";
import { SpanStrip, type StripRecord, type StripSpan } from "./SpanStrip";

const start = "2026-11-26T10:00:00.000Z";

const spans: StripSpan[] = [
  { id: "root", name: "POST /boards/import", start, durationMs: 41, failed: false },
  { id: "sql", name: "UPDATE BoardImport", start: "2026-11-26T10:00:00.006Z", durationMs: 34, failed: true },
];

const records: StripRecord[] = [
  { id: "1", at: start, tone: "info", label: "Import started" },
  { id: "2", at: "2026-11-26T10:00:00.028Z", tone: "warning", label: "Retrying the update" },
  { id: "3", at: "2026-11-26T10:00:00.041Z", tone: "error", label: "Deadlock victim", own: true },
];

/** Draws the request: spans open as actions, records other than its own open too. */
function draw(onSpan = vi.fn(), onRecord = vi.fn()) {
  return render(
    <SpanStrip
      title="Its request"
      start={start}
      durationMs={41}
      spans={spans}
      records={records}
      ownName="this line"
      span={(one) => ({ onOpen: () => onSpan(one.id), says: "Click to open the span" })}
      record={(one) => (one.own ? null : { onOpen: () => onRecord(one.id), says: "Click to open the line" })}
    />,
  );
}

describe("SpanStrip", () => {
  it("SpanStrip_DrawsSpansAsBarsAndRecordsAsDotsWithItsOwnRinged", () => {
    const { container } = draw();

    expect(container.querySelectorAll("[data-mark=span]")).toHaveLength(2);
    expect(container.querySelector("[data-mark=span].failed")).toHaveAttribute(
      "aria-label",
      "UPDATE BoardImport, 34 ms, failed. Click to open the span",
    );
    expect(container.querySelectorAll("[data-mark=record]")).toHaveLength(3);
    expect(container.querySelector("[data-mark=record].own .ins-strip-ring")).not.toBeNull();
    expect(screen.getByText("this line · 41 ms")).toBeInTheDocument();
    expectNoDeadMarks(container);
  });

  it("SpanStrip_Keyboard_ReadsSpansThenRecordsAndOpensWithEnter", () => {
    const onSpan = vi.fn();
    const onRecord = vi.fn();
    draw(onSpan, onRecord);

    const surface = screen.getByRole("application", { name: "Its request: use the arrow keys to read each part" });
    fireEvent.focus(surface);
    expect(screen.getByRole("status")).toHaveTextContent("POST /boards/import");

    fireEvent.keyDown(surface, { key: "ArrowRight" });
    expect(screen.getByRole("status")).toHaveTextContent("UPDATE BoardImport");
    expect(screen.getByRole("status")).toHaveTextContent("Failed after");
    fireEvent.keyDown(surface, { key: "Enter" });
    expect(onSpan).toHaveBeenCalledWith("sql");

    fireEvent.keyDown(surface, { key: "ArrowRight" });
    fireEvent.keyDown(surface, { key: "ArrowRight" });
    expect(screen.getByRole("status")).toHaveTextContent("28 ms into it");
    expect(screen.getByRole("status")).toHaveTextContent("Retrying the update");
    fireEvent.keyDown(surface, { key: "Enter" });
    expect(onRecord).toHaveBeenCalledWith("2");
  });

  it("SpanStrip_RecordBeforeTheRequest_SaysHowLongBefore", () => {
    const { container } = render(
      <SpanStrip
        title="Its request"
        start={start}
        durationMs={41}
        spans={spans}
        records={[{ id: "0", at: "2026-11-26T09:59:59.000Z", tone: "info", label: "Queued" }]}
        span={() => null}
        record={() => ({ onOpen: () => undefined, says: "Click to open the line" })}
      />,
    );

    expect(container.querySelector("[data-mark=record]")).toHaveAttribute(
      "aria-label",
      "1.00 s before it: Queued. Click to open the line",
    );
  });
});

describe("SpanStrip timeline", () => {
  const request: StripSpan = {
    id: "r",
    name: "GET /api/search",
    lane: "vpower2-api",
    start,
    durationMs: 302,
    failed: false,
    phases: [
      { start: "2026-11-26T10:00:00.209Z", durationMs: 78, label: "waiting on SQL", kind: "wait" },
      { start: "2026-11-26T10:00:00.287Z", durationMs: 15, label: "→ 500", kind: "error" },
    ],
  };
  const query: StripSpan = {
    id: "q",
    name: "SELECT Users",
    lane: "SQL Server",
    start: "2026-11-26T10:00:00.209Z",
    durationMs: 78,
    failed: true,
  };

  /** Draws the failed search with its cancel flag. */
  function drawTimeline() {
    return render(
      <SpanStrip
        title="What happened"
        start={start}
        durationMs={302}
        spans={[request, query]}
        records={[]}
        flags={[{ id: "cancel", at: "2026-11-26T10:00:00.287Z", label: "Cancelled by the caller", tone: "warning" }]}
        span={(one) => ({ onOpen: () => one.id, says: "Click to open the span" })}
        record={() => null}
      />,
    );
  }

  it("SpanStrip_Axis_MarksTheStartRoundTimesNearTheQuartersAndTheEnd", () => {
    const { container } = drawTimeline();
    const ticks = [...container.querySelectorAll(".ins-strip-tick text")].map((tick) => tick.textContent);

    expect(ticks).toEqual(["0", "75 ms", "150 ms", "225 ms", "302 ms"]);
    expect(container.querySelectorAll(".ins-strip-grid")).toHaveLength(5);
  });

  it("SpanStrip_Lanes_NameWhereEachSpanRan", () => {
    const { container } = drawTimeline();
    const lanes = [...container.querySelectorAll(".ins-strip-lane")].map((lane) => lane.textContent);

    expect(lanes).toEqual(["vpower2-api", "SQL Server"]);
  });

  it("SpanStrip_Phases_AreDrawnInTheBarAndRead", () => {
    const { container } = drawTimeline();

    expect(container.querySelectorAll(".ins-strip-phase")).toHaveLength(2);
    expect(container.querySelector(".ins-strip-phase.error")).not.toBeNull();

    const surface = screen.getByRole("application", { name: "What happened: use the arrow keys to read each part" });
    fireEvent.focus(surface);
    expect(screen.getByRole("status")).toHaveTextContent("waiting on SQL");
    expect(screen.getByRole("status")).toHaveTextContent("78 ms");
  });

  it("SpanStrip_Flag_IsDrawnAcrossAndTheKeyboardReachesIt", () => {
    const { container } = drawTimeline();

    expect(container.querySelector(".ins-strip-flag.warning")).not.toBeNull();

    const surface = screen.getByRole("application", { name: "What happened: use the arrow keys to read each part" });
    fireEvent.focus(surface);
    fireEvent.keyDown(surface, { key: "End" });
    expect(screen.getByRole("status")).toHaveTextContent("Cancelled by the caller");
    expect(screen.getByRole("status")).toHaveTextContent("287 ms into it");
    expectNoDeadMarks(container);
  });
});
