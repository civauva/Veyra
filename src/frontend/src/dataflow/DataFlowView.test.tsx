import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import type { DataFlow } from "../api/types";
import { DataFlowTools, DataFlowView } from "./DataFlowView";
import { busyFlow, quietFlow } from "./testDataFlow";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { dataFlow: vi.fn() } };
});

/** The tools and the view together, as the Overview puts them, with Pause working. */
function Flow() {
  const [paused, setPaused] = useState(false);

  return (
    <>
      <DataFlowTools paused={paused} onPausedChange={setPaused} />
      <DataFlowView paused={paused} />
    </>
  );
}

function renderFlow(path = "/?tab=flow&range=1h") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Flow />
    </MemoryRouter>,
  );
}

/** The busy flow with one queue changed. */
function withTraces(change: Partial<DataFlow["queues"][number]>): DataFlow {
  return {
    ...busyFlow,
    queues: busyFlow.queues.map((queue) => (queue.signal === "traces" ? { ...queue, ...change } : queue)),
  };
}

/** The box around a link or a name, which carries the state. */
function boxOf(element: HTMLElement): HTMLElement {
  const box = element.closest<HTMLElement>(".df-box, .df-job, .df-figure");

  if (!box) {
    throw new Error("No box around the element.");
  }

  return box;
}

/** The flow line whose screen-reader label starts with the given words. */
function flowOf(label: string): HTMLElement {
  const flow = screen.getByText(`${label}:`, { exact: false }).closest<HTMLElement>(".df-flow");

  if (!flow) {
    throw new Error(`No flow line for ${label}.`);
  }

  return flow;
}

beforeEach(() => {
  vi.mocked(api.dataFlow).mockResolvedValue(busyFlow);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("DataFlowView", () => {
  it("DataFlowView_Figures_ShowTheFiveFiguresWithTheirHelp", async () => {
    renderFlow();

    const figures = await screen.findByRole("region", { name: "Flow figures" });
    expect(figures).toHaveTextContent("Received?4.70k rec/sfrom 13 senders");
    expect(figures).toHaveTextContent("Stored?4.69k rec/sin batches of 500");
    expect(figures).toHaveTextContent("Refused (503)?42 /mintraces queue is full");
    expect(figures).toHaveTextContent("Lost?120 spans · 1 hdropped, queue full");
    expect(figures).toHaveTextContent("Ingest lag?0.4 sreceived → searchable");

    for (const name of ["Received", "Stored", "Refused (503)", "Lost", "Ingest lag"]) {
      expect(within(figures).getByRole("button", { name: `What ${name} means` })).toBeInTheDocument();
    }
  });

  it("DataFlowView_Lost_IsRedAndLeadsToTheIngestionSettings", async () => {
    renderFlow();

    const lost = await screen.findByRole("link", { name: "Lost" });
    expect(boxOf(lost)).toHaveClass("warning");
    expect(lost).toHaveAttribute("href", "/settings?section=Ingestion&range=1h");
    expect(boxOf(screen.getByRole("link", { name: "Refused (503)" }))).toHaveClass("caution");
  });

  it("DataFlowView_NothingLostOrRefused_SaysSoWithoutColour", async () => {
    vi.mocked(api.dataFlow).mockResolvedValue(quietFlow);
    renderFlow();

    const figures = await screen.findByRole("region", { name: "Flow figures" });
    expect(figures).toHaveTextContent("nothing refused");
    expect(figures).toHaveTextContent("Lost?0 records · 1 hnothing dropped");
    expect(figures).toHaveTextContent("Ingest lag?— received → searchable");
    expect(within(figures).queryByRole("link")).not.toBeInTheDocument();
    expect(boxOf(within(figures).getByText("Lost"))).not.toHaveClass("warning");
    expect(screen.queryByText(/503 ·/)).not.toBeInTheDocument();
  });

  it("DataFlowView_Senders_ListEachKindWithItsRateAndBackpressure", async () => {
    renderFlow();

    const senders = await screen.findByRole("region", { name: "Senders" });
    expect(within(senders).getByRole("heading", { name: "Senders · 13" })).toBeInTheDocument();
    expect(within(senders).getAllByRole("listitem")).toHaveLength(4);
    expect(senders).toHaveTextContent("OTel SDKs6 serviceslogs · traces · metrics");
    expect(senders).toHaveTextContent("2 agents · sql-01, sql-02");
    expect(senders).toHaveTextContent("1.9k/s");
    expect(senders).toHaveTextContent("85/s");

    const collectors = within(senders).getByRole("link", { name: "Collectors" });
    expect(boxOf(collectors)).toHaveClass("caution");
    expect(collectors.closest("li")).toHaveTextContent("503 · 42/min");
    expect(within(senders).getByRole("button", { name: "What Collectors means" })).toBeInTheDocument();
    expect(within(senders).queryByRole("button", { name: "What OTel SDKs means" })).not.toBeInTheDocument();
  });

  it("DataFlowView_Queues_ShowHowFullAndCautionFrom80Percent", async () => {
    renderFlow();

    const ingestion = await screen.findByRole("region", { name: "Ingestion" });
    expect(ingestion).toHaveTextContent("HTTP 4318 · gRPC 4317");
    expect(ingestion).toHaveTextContent("Keys checked · 0 refused");
    expect(ingestion).toHaveTextContent("3 writers · COPY 500 rows");

    const traces = within(ingestion).getByRole("meter", { name: "Traces queue full" });
    expect(traces).toHaveAttribute("aria-valuenow", "91");
    expect(boxOf(traces)).toHaveClass("caution");
    expect(boxOf(traces)).toHaveTextContent("45.5k of 50k · 120 dropped");
    expect(within(boxOf(traces)).getByText("120 dropped")).toHaveClass("df-bad");
    expect(within(ingestion).getByRole("button", { name: "What Traces queue means" })).toBeInTheDocument();

    const logs = within(ingestion).getByRole("meter", { name: "Logs queue full" });
    expect(boxOf(logs)).toHaveClass("ok");
    expect(boxOf(logs)).toHaveTextContent("Logs queue23%11.5k of 50k · 2.1k/s in");
    expect(within(ingestion).queryByRole("button", { name: "What Logs queue means" })).not.toBeInTheDocument();
  });

  it("DataFlowView_FullQueue_IsAWarningAndSaysHowToFixIt", async () => {
    vi.mocked(api.dataFlow).mockResolvedValue(withTraces({ queued: 49_000, ratio: 0.98, state: "warning" }));
    const user = userEvent.setup();
    renderFlow();

    const traces = await screen.findByRole("meter", { name: "Traces queue full" });
    expect(boxOf(traces)).toHaveClass("warning");
    expect(boxOf(traces)).toHaveTextContent("98%");

    await user.click(screen.getByRole("button", { name: "What Traces queue means" }));

    expect(screen.getByRole("tooltip")).toHaveTextContent("Raise the queue's limit in Settings → Ingestion");
  });

  it("DataFlowView_Storage_ShowsEachStoreAndLinksToItsScreen", async () => {
    renderFlow();

    const storage = await screen.findByRole("region", { name: "Storage" });
    expect(storage).toHaveTextContent("PostgreSQLveyra-db · 96.4 GB");
    expect(storage).toHaveTextContent("Logs41.2 GBdaily partitions · 14 days");
    expect(storage).toHaveTextContent("Traces22.0 GBspans and job runs · 7 days");
    expect(storage).toHaveTextContent("Retention runs hourly");
    expect(within(storage).getByRole("link", { name: "Logs" })).toHaveAttribute("href", "/explore/logs?range=1h");
    expect(within(storage).getByRole("link", { name: "Metrics" })).toHaveAttribute("href", "/explore/metrics?range=1h");
    expect(within(storage).getByRole("link", { name: "Traces" })).toHaveAttribute("href", "/explore/traces?range=1h");
  });

  it("DataFlowView_Links_OpenWhatIsBehindEachPart", async () => {
    renderFlow();

    const consumers = await screen.findByRole("region", { name: "Screens and alerts" });
    expect(consumers).toHaveTextContent("Screens7 live");
    expect(consumers).toHaveTextContent("Alert evaluation3 openevery 30 s · 1 critical");
    expect(consumers).toHaveTextContent("Incidentsrelated alerts grouped");
    expect(consumers).toHaveTextContent("Notifications?1 retryingoutbox · 2 waiting");
    expect(within(consumers).getByRole("link", { name: "Alert evaluation" })).toHaveAttribute(
      "href",
      "/alerts?range=1h",
    );
    expect(within(consumers).getByRole("link", { name: "Incidents" })).toHaveAttribute("href", "/incidents?range=1h");
    expect(within(consumers).getByRole("link", { name: "Notifications" })).toHaveAttribute(
      "href",
      "/notifications?range=1h",
    );
    expect(within(consumers).queryByRole("link", { name: "Screens" })).not.toBeInTheDocument();

    const senders = screen.getByRole("region", { name: "Senders" });
    expect(within(senders).getByRole("link", { name: "OTel SDKs" })).toHaveAttribute("href", "/services?range=1h");
    expect(screen.getByRole("link", { name: "Logs queue" })).toHaveAttribute(
      "href",
      "/settings?section=Ingestion&range=1h",
    );
    expect(screen.getByRole("link", { name: "Ingestion settings" })).toHaveAttribute(
      "href",
      "/settings?section=Ingestion&range=1h",
    );
  });

  it("DataFlowView_Work_ListsEachJobWithItsState", async () => {
    renderFlow();

    const work = await screen.findByRole("region", { name: "Veyra’s own work" });
    expect(within(work).getAllByRole("listitem")).toHaveLength(6);

    const outbox = within(work).getByRole("link", { name: "Outbox delivery" });
    expect(boxOf(outbox)).toHaveClass("caution");
    expect(boxOf(outbox)).toHaveTextContent("every 5 s · 1 retrying · ran 2 s ago");
    expect(within(boxOf(outbox)).getByRole("img", { name: "needs a look" })).toBeInTheDocument();
    expect(within(work).getByRole("button", { name: "What Outbox delivery means" })).toBeInTheDocument();
    expect(outbox).toHaveAttribute("href", "/notifications?range=1h");

    expect(boxOf(within(work).getByRole("link", { name: "Alert evaluation" }))).toHaveTextContent(
      "every 30 s · ran 4 s ago",
    );
    expect(boxOf(within(work).getByRole("link", { name: "Weekly digest" }))).toHaveTextContent("weekly · not run yet");
  });

  it("DataFlowView_Since_SaysTheFiguresAreLiveSinceVeyraStarted", async () => {
    renderFlow();

    expect(await screen.findByText("Live, counted since Veyra started, Today 08:12")).toBeInTheDocument();
  });

  it("DataFlowView_Pause_StopsRefreshingUntilResumed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderFlow();
    await screen.findByRole("region", { name: "Flow figures" });
    expect(api.dataFlow).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(api.dataFlow).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole("button", { name: "Pause" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });

    expect(api.dataFlow).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Paused · records per second, 10-second average")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Resume" }));

    expect(api.dataFlow).toHaveBeenCalledTimes(3);
  });

  it("DataFlowView_RefreshFails_KeepsTheLastPicture", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(api.dataFlow).mockResolvedValueOnce(busyFlow).mockRejectedValueOnce(new ApiError(503, "Unavailable"));
    renderFlow();
    await screen.findByRole("region", { name: "Flow figures" });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(await screen.findByRole("alert")).toHaveTextContent("Could not refresh: Unavailable");
    expect(screen.getByRole("region", { name: "Flow figures" })).toHaveTextContent("4.70k");
  });
  it("DataFlowView_Live_MovesTheLinesThatCarryRecords", async () => {
    vi.mocked(api.dataFlow).mockResolvedValue(withTraces({ inPerSecond: 0, outPerSecond: 0 }));
    renderFlow();
    await screen.findByRole("region", { name: "Flow figures" });

    expect(flowOf("OTel SDKs into the receiver")).toHaveClass("moving");
    expect(flowOf("Collectors into the receiver")).toHaveClass("moving");
    expect(flowOf("Logs queue into the logs store")).toHaveClass("moving");
    expect(flowOf("Traces queue into the traces store")).not.toHaveClass("moving");
    // The query layer's lines carry no rate: they show what reads, not records moving.
    for (const line of document.querySelectorAll(".df-store-row .df-flow, .df-consumer-row .df-flow")) {
      expect(line).not.toHaveClass("moving");
    }
  });

  it("DataFlowView_Live_LetsTheBoxesThatReceiveRecordsBreathe", async () => {
    vi.mocked(api.dataFlow).mockResolvedValue(withTraces({ inPerSecond: 0, outPerSecond: 0 }));
    renderFlow();
    await screen.findByRole("region", { name: "Flow figures" });

    expect(screen.getByText("OTLP receiver").closest(".df-receiver")).toHaveClass("receiving");
    expect(boxOf(screen.getByRole("link", { name: "Logs queue" }))).toHaveClass("receiving");
    expect(boxOf(screen.getByRole("link", { name: "Logs" }))).toHaveClass("receiving");
    expect(boxOf(screen.getByRole("link", { name: "Traces queue" }))).not.toHaveClass("receiving");
    expect(boxOf(screen.getByRole("link", { name: "Traces" }))).not.toHaveClass("receiving");
    expect(boxOf(screen.getByRole("link", { name: "OTel SDKs" }))).not.toHaveClass("receiving");
  });

  it("DataFlowView_Quiet_NothingMovesOrBreathes", async () => {
    vi.mocked(api.dataFlow).mockResolvedValue(quietFlow);
    renderFlow();
    await screen.findByRole("region", { name: "Flow figures" });

    expect(document.querySelectorAll(".moving, .receiving")).toHaveLength(0);
  });

  it("DataFlowView_Paused_StopsEveryMovement", async () => {
    const user = userEvent.setup();
    renderFlow();
    await screen.findByRole("region", { name: "Flow figures" });
    expect(document.querySelectorAll(".moving").length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "Pause" }));

    expect(document.querySelectorAll(".moving, .receiving")).toHaveLength(0);
  });
});
