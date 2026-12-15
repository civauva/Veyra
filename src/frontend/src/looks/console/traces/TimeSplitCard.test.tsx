import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api } from "../../../api/client";
import type { ClickActions, TimeLayer, Trace } from "../../../api/types";
import { checkoutTrace, orderClick } from "../../../traces/testTraces";
import { TimeSplitCard } from "./TimeSplitCard";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { clickActions: vi.fn(), createCatchRule: vi.fn() } };
});

const layers: TimeLayer[] = ["browser", "network", "backend", "database"];

/** The checkout trace as a click: a split, and each span in a layer. */
const clicked: Trace = {
  ...checkoutTrace,
  spans: checkoutTrace.spans.map((span, index) => ({ ...span, layer: layers[index % layers.length] })),
  summary: {
    ...checkoutTrace.summary,
    split: {
      totalMs: 1840,
      browserMs: 930,
      browserBeforeMs: 120,
      browserAfterMs: 810,
      networkMs: 210,
      network: null,
      backendMs: 380,
      databaseMs: 190,
      otherMs: 130,
      startsAt: "click",
      action: "Save order",
      statements: 3,
      otherTargets: ["payments-api"],
    },
  },
};

const share = { totalMs: 600, browserMs: 300, networkMs: 100, backendMs: 100, databaseMs: 100, otherMs: 0 };

const actions: ClickActions = {
  actions: [
    {
      action: "Save order",
      route: "/orders/{id}",
      traces: 40,
      clicks: 400,
      enough: true,
      p50: share,
      p95: { ...share, totalMs: 1700, browserMs: 1300 },
      slowestTraceId: "ffff0000ffff0000ffff0000ffff0000",
      slowestStart: "2026-12-15T10:00:00Z",
    },
  ],
  traces: 40,
  maxTraces: 200,
  sampled: true,
  enoughFor: 20,
};

/** The trace's first span, which the fixtures make its root. */
function rootOf(trace: Trace) {
  const root = trace.spans[0];

  if (!root) {
    throw new Error("The fixture has no spans.");
  }

  return root;
}

/** The card with its drill kept as the trace page keeps it, in state that stands for the address. */
function Card({ trace, onSpan }: { trace: Trace; onSpan: (spanId: string) => void }) {
  const [path, setPath] = useState<string[]>([]);

  return <TimeSplitCard trace={trace} root={rootOf(trace)} path={path} onPath={setPath} onSpan={onSpan} />;
}

function renderCard(trace: Trace, onSpan = vi.fn()) {
  vi.mocked(api.clickActions).mockResolvedValue(actions);
  render(
    <MemoryRouter>
      <Card trace={trace} onSpan={onSpan} />
    </MemoryRouter>,
  );

  return onSpan;
}

/** Picks a row of the step drawn as a column, by the start of its name. */
async function pick(step: string, row: string) {
  await userEvent.click(
    within(screen.getByRole("region", { name: step })).getByRole("button", { name: new RegExp(`^${row}, `) }),
  );
}

describe("TimeSplitCard", () => {
  it("names the largest layer and draws each part with its time under the pointer", async () => {
    renderCard(clicked);

    expect(screen.getByRole("heading", { name: "Where the time went" })).toBeInTheDocument();
    expect(screen.getAllByText("browser")[0]).toHaveClass("ts-word", "ts-browser");
    expect(screen.getByRole("button", { name: /^Browser, drawing the answer: 810 ms, 44%/ })).toHaveClass("ts-after");
    expect(screen.getByRole("button", { name: /^Database: 190 ms, 10%/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("p95")).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Open the slowest click →" })).toHaveAttribute(
      "href",
      "/traces/ffff0000ffff0000ffff0000ffff0000?at=2026-12-15T10%3A00%3A00Z",
    );
  });

  it("opens on the click's step, its layers each saying whether it goes deeper", () => {
    renderCard(orderClick);

    const click = screen.getByRole("region", { name: "Save order" });
    const rows = within(click).getAllByRole("button");

    expect(rows.map((row) => row.getAttribute("aria-label"))).toEqual([
      "Browser, 930 ms, 120 ms before the call · 810 ms drawing. Go deeper.",
      "Network and path, 210 ms, DNS 20 ms · connect 90 ms · TLS 50 ms. Go deeper.",
      "Backend, 380 ms, own work in 1 request. Go deeper.",
      "Database, 190 ms, 3 statements in 2 databases. Go deeper.",
      "Other calls, 130 ms, payments-api. Go deeper.",
    ]);
  });

  it("drills from a part of the bar down to a statement, folding the steps without room into rails", async () => {
    const onSpan = renderCard(orderClick);

    await userEvent.click(screen.getByRole("button", { name: /^Backend: / }));
    expect(screen.getByRole("button", { name: /^Backend, 380 ms/ })).toHaveAttribute("aria-pressed", "true");
    await pick("Backend", "POST /api/orders");
    await pick("POST /api/orders", "orders-db");
    expect(screen.getByRole("button", { name: "Back to Save order; picked Backend, 380 ms" })).toBeInTheDocument();
    await pick("orders-db", "INSERT order_lines");

    const details = screen.getByRole("region", { name: "INSERT order_lines" });
    expect(within(details).getByText("orders-db on sql-prod-01")).toBeInTheDocument();
    expect(within(details).getByText("Statement")).toBeInTheDocument();
    expect(within(details).getByText(/^INSERT INTO order_lines/)).toBeInTheDocument();
    expect(within(details).getByText("OrdersService.Save")).toBeInTheDocument();
    expect(within(details).getByRole("link", { name: "Traces with this statement →" })).toBeInTheDocument();

    await userEvent.click(within(details).getByRole("button", { name: "Show on the waterfall" }));
    expect(onSpan).toHaveBeenCalledWith("e");
  });

  it("goes back one step with ‹, which names where it goes, and with Escape", async () => {
    renderCard(orderClick);

    await pick("Save order", "Backend");
    await pick("Backend", "POST /api/orders");
    await userEvent.click(screen.getByRole("button", { name: "‹ Backend" }));
    expect(screen.queryByRole("region", { name: "POST /api/orders" })).not.toBeInTheDocument();

    screen.getByRole("button", { name: /^POST \/api\/orders, / }).focus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Backend" })).not.toBeInTheDocument();
  });

  it("ends on a piece of time the browser measured, with what it means", async () => {
    renderCard(orderClick);

    await pick("Save order", "Network and path");
    await pick("Network and path", "TLS handshake");

    const details = screen.getByRole("region", { name: "TLS handshake" });
    expect(within(details).getByText(/Agreeing on the encryption/)).toBeInTheDocument();
    expect(within(details).queryByRole("button", { name: "Show on the waterfall" })).not.toBeInTheDocument();
  });

  it("offers no catching to someone who may not edit traces", async () => {
    renderCard(clicked);

    await waitFor(() => expect(api.clickActions).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Catch more like this" })).not.toBeInTheDocument();
  });

  it("draws nothing for a trace without a split", () => {
    const { container } = render(
      <MemoryRouter>
        <TimeSplitCard trace={checkoutTrace} root={rootOf(checkoutTrace)} path={[]} onPath={vi.fn()} onSpan={vi.fn()} />
      </MemoryRouter>,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
