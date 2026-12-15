import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import type { CatchRule, ClickActions, Role } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { sessionWith } from "../users/testAccess";
import { ServiceClicks } from "./ServiceClicks";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: { clickActions: vi.fn(), catchRules: vi.fn(), createCatchRule: vi.fn(), stopCatchRule: vi.fn() },
  };
});

/** Two actions: one with a split, one with too few clicks. */
const actions: ClickActions = {
  actions: [
    {
      action: "Save order",
      route: "/orders/{id}",
      traces: 120,
      clicks: 2_400,
      enough: true,
      p50: { totalMs: 800, browserMs: 100, networkMs: 60, backendMs: 240, databaseMs: 400, otherMs: 0 },
      p95: { totalMs: 2_000, browserMs: 200, networkMs: 100, backendMs: 500, databaseMs: 1_200, otherMs: 0 },
      slowestTraceId: "abc123",
      slowestStart: "2026-12-15T09:30:00Z",
    },
    {
      action: "Export",
      route: null,
      traces: 4,
      clicks: 4,
      enough: false,
      p50: null,
      p95: null,
      slowestTraceId: "def456",
      slowestStart: "2026-12-15T09:40:00Z",
    },
  ],
  traces: 124,
  maxTraces: 200,
  sampled: true,
  enoughFor: 20,
};

/** An active rule of every visitor, and one that ended. */
const activeRule: CatchRule = {
  id: "r1",
  action: "Save order",
  route: null,
  onlyMine: false,
  slowerThanMs: 1_000,
  failedOnly: false,
  maxTraces: 20,
  endsAt: "2026-12-15T10:20:00Z",
  caught: 7,
  active: true,
  createdByName: "Ana Silva",
  createdAt: "2026-12-15T09:50:00Z",
  stoppedAt: null,
  mine: true,
};

const endedRule: CatchRule = {
  ...activeRule,
  id: "r0",
  action: null,
  onlyMine: true,
  slowerThanMs: null,
  maxTraces: null,
  caught: 31,
  active: false,
  createdByName: "Dana Kim",
  mine: false,
};

function show(role: Role = "Editor", at = "/services/shop-web/clicks?range=6h") {
  return render(
    <SignedIn session={sessionWith(role)}>
      <MemoryRouter initialEntries={[at]}>
        <div data-view="advanced">
          <ServiceClicks service="shop-web" environment="production" range="6h" />
        </div>
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-15T10:00:00Z") });
  vi.mocked(api.clickActions).mockResolvedValue(actions);
  vi.mocked(api.catchRules).mockResolvedValue({
    rules: [activeRule, endedRule],
    active: 1,
    maxActive: 10,
    browserApp: true,
  });
  vi.mocked(api.stopCatchRule).mockResolvedValue({ ...activeRule, active: false, stoppedAt: "2026-12-15T10:00:00Z" });

  return () => vi.useRealTimers();
});

describe("ServiceClicks", () => {
  it("ServiceClicks_Split_DrawsEachActionsP50AndP95ByLayerAndOpensTheSlowestTrace", async () => {
    show();

    const list = await screen.findByRole("list", { name: "Actions" });
    expect(screen.getByText(/Save order is the slowest typical click: 800 ms/)).toHaveTextContent(
      "most of it database (50%)",
    );
    const save = within(list).getAllByRole("listitem")[0] as HTMLElement;
    expect(save).toHaveTextContent("2,400 clicks");
    expect(within(save).getByRole("group", { name: "Save order, typical click (p50)" })).toBeInTheDocument();
    expect(within(save).getByRole("group", { name: "Save order, slow click (p95)" })).toBeInTheDocument();

    const database = within(save).getByRole("link", {
      name: "Save order: Database 400 ms, 50% of a typical click (p50)",
    });
    expect(database).toHaveAttribute("title", "Database 400 ms, 50% of a typical click (p50)");
    // The trace opens at its time, keeping the range.
    expect(database).toHaveAttribute("href", "/traces/abc123?at=2026-12-15T09%3A30%3A00Z&range=6h");
    // A layer without time draws no segment.
    expect(within(save).queryByRole("link", { name: /Other calls/ })).toBeNull();
  });

  it("ServiceClicks_PointedSegment_SaysItsValueUnderTheBarsAndTheKeyboardReachesIt", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    show();

    const list = await screen.findByRole("list", { name: "Actions" });
    const save = within(list).getAllByRole("listitem")[0] as HTMLElement;
    expect(save).toHaveTextContent("p50 800 ms · p95 2.00 s");

    const browser = within(save).getByRole("link", {
      name: "Save order: Browser 100 ms, 13% of a typical click (p50)",
    });
    // Every segment is a link, so the keyboard reaches it; focus says its value as the pointer does.
    act(() => browser.focus());
    expect(save).toHaveTextContent("Browser 100 ms, 13% of a typical click (p50)");

    await user.hover(
      within(save).getByRole("link", { name: "Save order: Database 1.20 s, 60% of a slow click (p95)" }),
    );
    expect(save).toHaveTextContent("Database 1.20 s, 60% of a slow click (p95)");
  });

  it("ServiceClicks_TooFewClicks_SaysSoAndCatchesTheNext20", async () => {
    vi.mocked(api.createCatchRule).mockResolvedValue({
      rule: { ...activeRule, id: "r2", action: "Export" },
      link: null,
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    show();

    const list = await screen.findByRole("list", { name: "Actions" });
    const exportRow = within(list).getAllByRole("listitem")[1] as HTMLElement;
    expect(exportRow).toHaveTextContent("4 of 20 clicks — not enough for a split yet");

    await user.click(within(exportRow).getByRole("button", { name: "Catch the next 20 clicks of Export" }));

    expect(api.createCatchRule).toHaveBeenCalledWith({
      service: "shop-web",
      environment: "production",
      action: "Export",
      route: null,
      onlyMine: false,
      slowerThanMs: null,
      failedOnly: false,
      maxTraces: 20,
      minutes: 30,
    });
  });

  it("ServiceClicks_NotSampled_SaysTheFiguresLeanSlow", async () => {
    vi.mocked(api.clickActions).mockResolvedValue({ ...actions, sampled: false });
    show();

    expect(await screen.findByRole("note")).toHaveTextContent(
      "Only slow, failed, and caught clicks arrived, so these figures lean slow.",
    );
  });

  it("ServiceClicks_CatchList_ListsActiveRulesInSimpleAndEndedOnesInAdvanced", async () => {
    show();

    const active = await screen.findByRole("list", { name: "Active catch rules" });
    const rule = within(active).getByRole("listitem", { name: "Save order" });
    expect(rule).toHaveTextContent("slower than 1.00 s");
    expect(rule).toHaveTextContent("every visitor");
    expect(rule).toHaveTextContent("7 of 20");
    expect(rule).toHaveTextContent("by Ana Silva (you) · 20 min left");
    expect(screen.getByText("1 of 10 active")).toBeInTheDocument();

    const ended = screen.getByRole("list", { name: "Ended catch rules" });
    expect(ended.closest(".advanced-only")).not.toBeNull();
    const old = within(ended).getByRole("listitem", { name: "Any action" });
    expect(old).toHaveTextContent("only my browser");
    expect(old).toHaveTextContent("31 caught");
    expect(within(old).queryByRole("button", { name: /Stop/ })).toBeNull();
  });

  it("ServiceClicks_TraceMe_MakesARuleForOnlyThisBrowserAndShowsItsLinkOnce", async () => {
    vi.mocked(api.createCatchRule).mockResolvedValue({
      rule: { ...activeRule, id: "r3", action: null, onlyMine: true, maxTraces: null },
      link: "https://shop.example.com/?veyra-catch=one-time-code",
    });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    show();

    await user.click(await screen.findByRole("button", { name: "Trace me" }));

    expect(api.createCatchRule).toHaveBeenCalledWith({
      service: "shop-web",
      environment: "production",
      action: null,
      route: null,
      onlyMine: true,
      slowerThanMs: null,
      failedOnly: false,
      maxTraces: null,
      minutes: 30,
    });
    const card = await screen.findByRole("region", { name: "The link of your browser" });
    expect(card).toHaveTextContent("https://shop.example.com/?veyra-catch=one-time-code");
    expect(card).toHaveTextContent("Open this link in the browser you want traced; the code stays in that tab only.");
    expect(within(card).getByRole("button", { name: "Copy" })).toBeInTheDocument();

    await user.click(within(card).getByRole("button", { name: "Done" }));

    expect(screen.queryByText(/one-time-code/)).toBeNull();
  });

  it("ServiceClicks_CatchForm_SendsWhatWasChosen", async () => {
    vi.mocked(api.createCatchRule).mockResolvedValue({ rule: activeRule, link: null });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    show();

    await screen.findByRole("list", { name: "Actions" });
    await user.click(screen.getByRole("button", { name: "Catch the next…" }));
    const form = screen.getByRole("form", { name: "Catch the next clicks" });
    await user.selectOptions(within(form).getByLabelText("Action"), "Save order");
    await user.type(within(form).getByLabelText(/Slower than/), "1500");
    await user.click(within(form).getByLabelText("Failed clicks only"));
    await user.click(within(form).getByRole("button", { name: "Start catching" }));

    expect(api.createCatchRule).toHaveBeenCalledWith({
      service: "shop-web",
      environment: "production",
      action: "Save order",
      route: null,
      onlyMine: false,
      slowerThanMs: 1500,
      failedOnly: true,
      maxTraces: 20,
      minutes: 30,
    });
  });

  it("ServiceClicks_ListFull_ShowsWhyTheServerRefused", async () => {
    vi.mocked(api.createCatchRule).mockRejectedValue(new ApiError(409, "Ten rules catch already. Stop one first."));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    show();

    await user.click(await screen.findByRole("button", { name: "Trace me" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Stop one first");
  });

  it("ServiceClicks_Stop_StopsTheRuleAndReadsTheListAgain", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    show();

    const active = await screen.findByRole("list", { name: "Active catch rules" });
    await user.click(within(active).getByRole("button", { name: "Stop catching Save order" }));

    expect(api.stopCatchRule).toHaveBeenCalledWith("r1", "shop-web", "production");
    expect(api.catchRules).toHaveBeenCalledTimes(2);
  });

  it("ServiceClicks_Viewer_SeesTheRulesWithoutWaysToChangeThem", async () => {
    show("Viewer");

    const list = await screen.findByRole("list", { name: "Actions" });
    await screen.findByRole("list", { name: "Active catch rules" });
    expect(screen.queryByRole("button", { name: "Trace me" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Catch the next…" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Stop catching/ })).toBeNull();
    expect(within(list).queryByRole("button", { name: /Catch the next 20/ })).toBeNull();
  });
});
