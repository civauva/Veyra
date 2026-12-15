import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api, ApiError } from "../../../api/client";
import {
  checkoutErrors,
  checkoutId,
  checkoutTrace,
  checkoutWithRepeat,
  customerRuns,
  pspLog,
} from "../../../traces/testTraces";
import { inSimple } from "../../../test/simpleView";
import { expectNoDeadMarks } from "../../../ui/instruments";
import { ConsoleTrace } from "./ConsoleTrace";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { trace: vi.fn(), traceRuns: vi.fn(), searchLogs: vi.fn() } };
});

/** Where the router is, so a test can read the address. */
function Address() {
  const location = useLocation();

  return <output data-testid="address">{`${location.pathname}${location.search}`}</output>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/traces/:traceId"
          element={
            <>
              <ConsoleTrace />
              <Address />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

/** The address's query now. */
function address(): URLSearchParams {
  return new URLSearchParams((screen.getByTestId("address").textContent ?? "").split("?")[1] ?? "");
}

beforeEach(() => {
  localStorage.setItem("veyra.view", "advanced");
  vi.mocked(api.trace).mockImplementation((_id, _at, errorsOnly) =>
    Promise.resolve(errorsOnly ? checkoutErrors : checkoutTrace),
  );
  vi.mocked(api.searchLogs).mockResolvedValue({ items: [pspLog], nextCursor: null });
  vi.mocked(api.traceRuns).mockImplementation((_trace, _span, options) =>
    Promise.resolve({ total: 12, runs: customerRuns(options.order, options.offset, Math.min(options.limit, 5)) }),
  );
});

/** Opens the checkout whose customer read ran twelve times, folded into one row (VEY-166). */
async function openRepeat() {
  vi.mocked(api.trace).mockResolvedValue(checkoutWithRepeat);
  renderAt(`/traces/${checkoutId}`);

  return screen.findByRole("region", { name: "N+1 queries" });
}

describe("ConsoleTrace", () => {
  it("ConsoleTrace_Opened_ShowsTheHeadFactsAndFigures", async () => {
    renderAt(`/traces/${checkoutId}`);

    expect(await screen.findByRole("heading", { level: 1, name: /POST \/api\/checkout/ })).toHaveTextContent("Failed");
    expect(screen.getByText("4bf92f3577…4736")).toBeVisible();
    expect(screen.getByText(/^Started Nov 9 (2026 )?12:00:00$/)).toBeVisible();

    const figures = screen.getByRole("region", { name: "Figures" });
    expect(within(figures).getByText("1.84 s")).toBeVisible();
    expect(within(figures).getByText("5 services · 3 levels")).toBeVisible();
    expect(within(figures).getByText("System.TimeoutException in psp-client")).toBeVisible();
    expect(within(figures).getByText("88%")).toBeVisible();
  });

  it("ConsoleTrace_Opened_DrawsTheWaterfallWithTheCriticalPathAndTheCauseSelected", async () => {
    renderAt(`/traces/${checkoutId}`);

    const waterfall = await screen.findByRole("list", { name: "Spans" });
    expect(within(waterfall).getAllByRole("listitem")).toHaveLength(5);
    expect(within(waterfall).getAllByTitle("On the critical path")).toHaveLength(4);

    const span = screen.getByRole("region", { name: "POST /authorize" });
    expect(within(span).getByText("The PSP did not answer within 1.5 s", { exact: false })).toBeVisible();
    expect(within(span).getByText("504")).toBeVisible();
  });

  it("ConsoleTrace_ErrorsOnly_AsksTheServerForTheFailedSpans", async () => {
    const user = userEvent.setup();
    renderAt(`/traces/${checkoutId}`);

    await user.click(await screen.findByRole("button", { name: "Errors only" }));

    await waitFor(() => expect(vi.mocked(api.trace).mock.lastCall?.[2]).toBe(true));
    expect(await screen.findByText(`3 of 5 spans`)).toBeVisible();
  });

  it("ConsoleTrace_LogsTab_ListsTheTracesRecords", async () => {
    const user = userEvent.setup();
    renderAt(`/traces/${checkoutId}`);

    await user.click(await screen.findByRole("tab", { name: /Logs of this trace/ }));

    expect(await screen.findByText(pspLog.body)).toBeVisible();
  });

  it("ConsoleTrace_NPlusOne_SaysWhatItCostsWhereItRanAndHowToFixIt", async () => {
    const card = await openRepeat();

    expect(within(card).getByRole("heading", { name: "The same query ran 12 times in one request" })).toBeVisible();
    expect(within(card).getByText("9% of the trace")).toBeVisible();
    expect(within(card).getByText(/differs only in its parameters/)).toBeVisible();
    expect(within(card).getByText(/db.Customer/)).toBeVisible();
    expect(within(card).getByText(/Under/)).toHaveTextContent("POST /payments");
  });

  it("ConsoleTrace_ShowTheFirstRun_OpensTheSpansTabUnfoldsItsParentsPicksAndPulsesTheRow", async () => {
    const user = userEvent.setup();
    const card = await openRepeat();
    await user.click(screen.getByRole("button", { name: "Hide the 2 spans under POST /payments" }));
    await user.click(screen.getByRole("tab", { name: /Logs of this trace/ }));

    await user.click(within(card).getByRole("button", { name: "Show the first run" }));

    const waterfall = await screen.findByRole("list", { name: "Spans" });
    const pick = within(waterfall).getByRole("button", { name: /^SELECT payments.customer/ });
    expect(pick).toHaveAttribute("aria-pressed", "true");
    expect(pick).toHaveFocus();
    expect(pick.closest("li")).toHaveClass("pulse-once");
  });

  it("ConsoleTrace_ShowTheSlowestRun_OpensTheFoldSlowestFirstAndPicksIt", async () => {
    const user = userEvent.setup();
    const card = await openRepeat();

    await user.click(within(card).getByRole("button", { name: /Show the slowest run/ }));

    await waitFor(() => expect(vi.mocked(api.traceRuns).mock.lastCall?.[2].order).toBe("slowest"));
    const waterfall = screen.getByRole("list", { name: "Spans" });
    const slowest = await within(waterfall).findByRole("button", { name: /slowest/, pressed: true });
    expect(slowest.closest("li")).toHaveAttribute("data-span", "00000000000000a7");
  });

  it("ConsoleTrace_FoldedRow_SaysHowManyRanAndPagesItsRuns", async () => {
    const user = userEvent.setup();
    await openRepeat();
    const waterfall = screen.getByRole("list", { name: "Spans" });
    expect(within(waterfall).getByText("×12")).toBeVisible();
    expect(screen.getByText("16 of 16 spans · 5 rows")).toBeVisible();

    await user.click(within(waterfall).getByRole("button", { name: "Show the 12 runs of SELECT payments.customer" }));

    expect(await within(waterfall).findByRole("button", { name: "Show 7 more of 7" })).toBeVisible();
    await user.click(within(waterfall).getByRole("button", { name: "Show 7 more of 7" }));
    await waitFor(() => expect(vi.mocked(api.traceRuns).mock.lastCall?.[2].offset).toBe(5));
  });

  it("ConsoleTrace_SpanAttributes_AreGroupedWithLongValuesOnTheirOwnLine", async () => {
    renderAt(`/traces/${checkoutId}`);

    const span = await screen.findByRole("region", { name: "POST /authorize" });

    expect(within(span).getByText("Request")).toBeVisible();
    expect(within(span).getByText("response.status_code")).toBeVisible();
    expect(within(span).getByRole("button", { name: "Copy http.route" })).toBeVisible();
  });

  it("ConsoleTrace_SpanInTheAddress_ShowsItAndAPickIsKeptThere", async () => {
    renderAt(`/traces/${checkoutId}?range=1h&span=0000000000000002`);

    expect(await screen.findByRole("region", { name: "POST /payments" })).toBeVisible();

    const waterfall = screen.getByRole("list", { name: "Spans" });
    await userEvent.click(within(waterfall).getByRole("button", { name: /^SELECT payments\.customer/ }));

    expect(screen.getByRole("region", { name: "SELECT payments.customer" })).toBeVisible();
    expect(address().get("span")).toBe("0000000000000004");
    expect(address().get("range")).toBe("1h");
  });

  it("ConsoleTrace_ZoomInTheAddress_ZoomsTheWaterfallAndResetClearsIt", async () => {
    renderAt(`/traces/${checkoutId}?zoom=0.25~0.5`);

    expect(await screen.findByText(/^Zoomed to 460 ms/)).toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Reset zoom" }));

    expect(address().has("zoom")).toBe(false);
  });

  it("ConsoleTrace_AttributeValue_OpensExploresTracesWithKeyAndValueInTheRange", async () => {
    renderAt(`/traces/${checkoutId}?range=6h`);

    const span = await screen.findByRole("region", { name: "POST /authorize" });
    const value = within(span).getByRole("link", { name: "504" });
    const [path, query] = (value.getAttribute("href") ?? "").split("?");

    expect(path).toBe("/explore/traces");
    expect(new URLSearchParams(query).get("q")).toBe("http.response.status_code:504");
    expect(new URLSearchParams(query).get("range")).toBe("6h");
  });

  it("ConsoleTrace_ServerSpan_LeadsToItsServiceAndToRequestsLikeIt", async () => {
    const root = checkoutTrace.spans[0];

    vi.mocked(api.trace).mockResolvedValue({
      ...checkoutTrace,
      spans: checkoutTrace.spans.map((span) =>
        span === root
          ? { ...span, attributes: { "http.route": "/api/checkout", "http.request.method": "POST" } }
          : span,
      ),
    });
    renderAt(`/traces/${checkoutId}?range=1h&span=0000000000000001`);

    const panel = await screen.findByRole("region", { name: "POST /api/checkout" });

    expect(within(panel).getByRole("link", { name: "checkout-web" })).toHaveAttribute(
      "href",
      "/services/checkout-web?range=1h&environment=production",
    );
    expect(within(panel).getByRole("link", { name: /Requests like it/ })).toHaveAttribute(
      "href",
      "/services/checkout-web/routes/POST%20%2Fapi%2Fcheckout?range=1h&environment=production",
    );
  });

  it("ConsoleTrace_Opened_HasNoDeadMarksAndItsServicesOpenTheirPages", async () => {
    const { container } = renderAt(`/traces/${checkoutId}?range=1h`);

    const services = await screen.findByRole("table", { name: "Services in this trace" });

    expect(within(services).getByRole("link", { name: /psp-client/ })).toHaveAttribute(
      "href",
      "/services/psp-client?range=1h",
    );
    expectNoDeadMarks(container);
  });

  it("ConsoleTrace_Simple_ShowsFourFiguresTheWaterfallAndLeavesLogsAndServicesToAdvanced", async () => {
    localStorage.setItem("veyra.view", "simple");
    const { container } = renderAt(`/traces/${checkoutId}`);

    await screen.findByRole("list", { name: "Spans" });
    const shown = inSimple(container);

    expect(shown.figures).toHaveLength(4);
    expect(shown.charts.map((chart) => chart.dataset.instrument)).toEqual(["waterfall"]);
    expect(screen.getByRole("tab", { name: /Logs of this trace/ })).toHaveClass("advanced-only");
    expect(screen.getByRole("table", { name: "Services in this trace" }).closest(".advanced-only")).not.toBeNull();
  });

  it("ConsoleTrace_Unknown_SaysItIsNotKept", async () => {
    vi.mocked(api.trace).mockRejectedValue(new ApiError(404, "Not found"));
    renderAt(`/traces/${checkoutId}`);

    expect(await screen.findByText(/No span of trace/)).toBeVisible();
  });
});
