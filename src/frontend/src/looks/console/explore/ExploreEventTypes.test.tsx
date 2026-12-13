import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../../../api/client";
import { api, ApiError } from "../../../api/client";
import type { LogEventType, LogQueryTerm } from "../../../api/types";
import { dayOfEventTypes } from "../../../logs/testEventTypes";
import { expectNoDeadMarks } from "../../../ui/instruments";
import { ExploreEventTypes, TemplateText } from "./ExploreEventTypes";

vi.mock("../../../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { logEventTypes: vi.fn() } };
});

/** Renders the event types of Explore's Logs tab over a fixed range. */
function renderTypes(terms: LogQueryTerm[] = [], extra: Record<string, string> = {}) {
  const address = `/explore/logs?${new URLSearchParams({
    from: "2026-12-02T10:00:00Z",
    to: "2026-12-03T10:00:00Z",
    ...extra,
  }).toString()}`;

  return render(
    <MemoryRouter initialEntries={[address]}>
      <ExploreEventTypes terms={terms} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(api.logEventTypes).mockResolvedValue(dayOfEventTypes);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("ExploreEventTypes", () => {
  it("ExploreEventTypes_Read_ListsTheTemplatesNewestFirstEachLeadingToItsLines", async () => {
    const { container } = renderTypes();

    await screen.findByText("Kept since", { exact: false });
    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(4);
    expect(within(rows[1] as HTMLElement).getByText("New")).toBeVisible();
    expect(vi.mocked(api.logEventTypes).mock.calls[0]?.[0]?.get("sort")).toBe("newest");
    expect(vi.mocked(api.logEventTypes).mock.calls[0]?.[0]?.get("limit")).toBe("20");
    expect(within(rows[2] as HTMLElement).getByRole("link", { name: /Order/ })).toHaveAttribute(
      "href",
      expect.stringContaining("q=type%3A5f1c2a9be03d4471"),
    );
    expectNoDeadMarks(container);
  });

  it("ExploreEventTypes_SortByLines_AsksTheServer", async () => {
    renderTypes();

    await userEvent.click(await screen.findByRole("button", { name: /Lines/ }));

    expect(vi.mocked(api.logEventTypes).mock.lastCall?.[0].get("sort")).toBe("count");
  });

  it("ExploreEventTypes_EveryType_AsksForMore", async () => {
    renderTypes();

    await userEvent.click(await screen.findByRole("button", { name: "Every type →" }));

    expect(vi.mocked(api.logEventTypes).mock.lastCall?.[0].get("limit")).toBe("200");
  });

  it("ExploreEventTypes_QueryOfOneType_SaysSoAndReadsNothing", () => {
    renderTypes([{ field: "type", op: ":", value: "5f1c2a9be03d4471", start: 0, end: 21 }]);

    expect(screen.getByText(/of one event type/)).toBeVisible();
    expect(api.logEventTypes).not.toHaveBeenCalled();
  });

  it("ExploreEventTypes_Refused_SaysWhatTheServerSaid", async () => {
    vi.mocked(api.logEventTypes).mockRejectedValue(new ApiError(400, "Event types are counted by service."));

    renderTypes();

    expect(await screen.findByText("Event types are counted by service.")).toBeVisible();
  });

  it("ExploreEventTypes_LongTemplate_FoldsAndShowAllOpensItWithoutLeavingTheRow", async () => {
    const long = `Import of {Count} reports failed. ${"Processing the unhandled report from the file storage. ".repeat(4)}`;
    const [first, ...rest] = dayOfEventTypes.items;
    vi.mocked(api.logEventTypes).mockResolvedValue({
      ...dayOfEventTypes,
      items: [{ ...(first as LogEventType), template: long }, ...rest],
    });
    renderTypes();

    await screen.findByText("Kept since", { exact: false });
    const row = screen.getAllByRole("row")[1] as HTMLElement;
    const template = row.querySelector(".ex-type-template");
    expect(template).toHaveClass("folded");

    await userEvent.click(within(row).getByRole("button", { name: "Show all" }));

    const opened = screen.getAllByRole("row")[1] as HTMLElement;
    expect(opened.querySelector(".ex-type-template")).not.toHaveClass("folded");
    expect(within(opened).getByRole("button", { name: "Show less" })).toBeVisible();
    expect(screen.getAllByRole("row")[2]?.querySelector(".ex-type-template button")).toBeNull();
  });

  it("ExploreEventTypes_Trend_IsBarsEachLeadingToTheTypesLinesInItsHour", async () => {
    renderTypes();

    await screen.findByText("Kept since", { exact: false });
    const row = screen.getAllByRole("row")[2] as HTMLElement;
    const trend = within(row).getByRole("application", { name: /^Lines of 5f1c2a9be03d4471 by hour/ });
    const bars = within(trend).getAllByRole("link");
    expect(bars).toHaveLength(24);

    const href = bars[0]?.getAttribute("href") ?? "";
    const params = new URLSearchParams(href.slice(href.indexOf("?") + 1));
    expect(params.get("q")).toBe("type:5f1c2a9be03d4471");
    expect(params.get("from")).toBe("2026-12-02T10:00:00Z");
    expect(params.get("to")).toBe("2026-12-02T11:00:00.000Z");
  });

  it("ExploreEventTypes_Type_IsShortWithItsWholeIdInItsTitle", async () => {
    renderTypes();

    await screen.findByText("Kept since", { exact: false });
    const row = screen.getAllByRole("row")[2] as HTMLElement;
    expect(within(row).getByText("5f1c2a9b")).toHaveAttribute("title", "5f1c2a9be03d4471");
  });

  it("TemplateText_WithValues_MarksEachHoleWithItsValue", () => {
    render(<TemplateText template="Order {OrderId} paid" values={{ OrderId: "7" }} />);

    expect(screen.getByText("7")).toHaveAttribute("title", "{OrderId} = 7");
  });
});
