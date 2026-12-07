import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { LogKeeping as Rules } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { sessionWith, settingsViewerAccess } from "../users/testAccess";
import { LogKeeping, previewText } from "./LogKeeping";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      logKeeping: vi.fn(),
      saveLogDropRules: vi.fn(),
      saveLogKeepRules: vi.fn(),
      countLogs: vi.fn(),
    },
  };
});

const rules: Rules = {
  drop: [
    { id: "d1", query: "service:health-check", enabled: true, droppedLastHour: 1_200 },
    { id: "d2", query: "level<info", enabled: false, droppedLastHour: 0 },
  ],
  keep: [
    { id: "k1", query: "level>=error", days: 90 },
    { id: "k2", query: "service:billing", days: 30 },
  ],
  droppedBelowLevelLastHour: 300,
  retentionDays: 14,
  dailyBytes: 1_000_000_000,
  mostDropRules: 50,
  mostKeepRules: 20,
  fewestKeepDays: 15,
  mostKeepDays: 400,
};

function show() {
  render(
    <MemoryRouter>
      <LogKeeping />
    </MemoryRouter>,
  );
}

describe("LogKeeping", () => {
  beforeEach(() => {
    vi.mocked(api.logKeeping).mockResolvedValue(rules);
    vi.mocked(api.saveLogDropRules).mockResolvedValue(rules);
    vi.mocked(api.saveLogKeepRules).mockResolvedValue(rules);
    // A tenth of the day's lines match any rule's query.
    vi.mocked(api.countLogs).mockImplementation((params) =>
      Promise.resolve({ count: params.has("q") ? 100 : 1_000, more: false, bound: null }),
    );
  });

  it("shows each drop rule with what it dropped and what it saves a day", async () => {
    show();

    const card = await screen.findByRole("article", { name: "Drop service:health-check" });
    expect(card).toHaveTextContent("On");
    expect(card).toHaveTextContent("1,200 dropped in the last hour");
    expect(await within(card).findByText("Matched 100 lines in the last 24 hours: saves about 100 MB."));
    expect(screen.getByRole("article", { name: "Drop level<info" })).toHaveTextContent("Off");
    expect(screen.getByText("1,500 lines dropped in the last hour, before they were stored.")).toBeInTheDocument();
  });

  it("shows each keep rule with its days and the space it keeps past the retention", async () => {
    show();

    const card = await screen.findByRole("article", { name: "Keep level>=error" });
    expect(card).toHaveTextContent("90 days");
    // A tenth of 1 GB a day, for the 76 days past the 14 every line is kept.
    expect(await within(card).findByText("Matched 100 lines in the last 24 hours: keeps about 7.6 GB."));
    expect(screen.getByText("Every line is kept 14 days; lines a rule matches are kept longer.")).toBeInTheDocument();
  });

  it("switches a drop rule off and saves the rules in order", async () => {
    const user = userEvent.setup();
    show();

    const card = await screen.findByRole("article", { name: "Drop service:health-check" });
    await user.click(within(card).getByRole("button", { name: "Switch off" }));

    expect(api.saveLogDropRules).toHaveBeenCalledWith([
      { id: "d1", query: "service:health-check", enabled: false },
      { id: "d2", query: "level<info", enabled: false },
    ]);
  });

  it("moves a keep rule up, as the first rule a line matches gives its days", async () => {
    const user = userEvent.setup();
    show();

    await user.click(await screen.findByRole("button", { name: "Move service:billing up" }));

    expect(api.saveLogKeepRules).toHaveBeenCalledWith([
      { id: "k2", query: "service:billing", days: 30 },
      { id: "k1", query: "level>=error", days: 90 },
    ]);
  });

  it("previews a new keep rule and adds it without an id", async () => {
    const user = userEvent.setup();
    show();

    const part = await screen.findByRole("region", { name: "Keep rules" });
    await user.type(within(part).getByLabelText("Keep lines that match"), "service:audit");
    await user.clear(within(part).getByLabelText("Days"));
    await user.type(within(part).getByLabelText("Days"), "365");
    await user.click(within(part).getByRole("button", { name: "Preview" }));

    expect(await within(part).findByRole("status")).toHaveTextContent("keeps about 35 GB.");

    await user.click(within(part).getByRole("button", { name: "Add the rule" }));

    expect(api.saveLogKeepRules).toHaveBeenLastCalledWith([
      { id: "k1", query: "level>=error", days: 90 },
      { id: "k2", query: "service:billing", days: 30 },
      { id: null, query: "service:audit", days: 365 },
    ]);
  });

  it("says what is wrong when the server refuses a rule", async () => {
    const user = userEvent.setup();
    vi.mocked(api.saveLogDropRules).mockRejectedValue(new Error("Drop rule 3 does not parse at 6: a value"));
    show();

    const part = await screen.findByRole("region", { name: "Drop rules" });
    await user.type(within(part).getByLabelText("Drop lines that match"), "level>=");
    await user.click(within(part).getByRole("button", { name: "Add the rule" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Drop rule 3 does not parse at 6");
  });

  it("is not shown to a person who is not an Admin", () => {
    render(
      <SignedIn session={sessionWith("Editor", settingsViewerAccess)}>
        <MemoryRouter>
          <LogKeeping />
        </MemoryRouter>
      </SignedIn>,
    );

    expect(screen.queryByRole("region", { name: "Drop rules" })).not.toBeInTheDocument();
    expect(api.logKeeping).not.toHaveBeenCalled();
  });
});

describe("previewText", () => {
  it("leaves out the space when the size of a day is not known", () => {
    expect(previewText({ count: { count: 5, more: true, bound: 5 }, share: 0.5 }, null, "saves", 1)).toBe(
      "Matched 5+ lines in the last 24 hours.",
    );
  });
});
