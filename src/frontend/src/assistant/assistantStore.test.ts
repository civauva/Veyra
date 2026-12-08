import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { assistantActions, resetAssistantForTests, useAssistant, useAssistantPage } from "./assistantStore";
import { Limits, type AssistantEntry } from "./entry";

const entry = {
  route: "database",
  question: () => "Is it coping?",
  parts: [],
  figures: [],
  read: () => ({ verdict: { tone: "ok", text: "Fine" }, parts: {}, figures: {} }),
} as unknown as AssistantEntry<number>;

const limits = new Limits([
  {
    rule: "db-cpu",
    advice: null,
    warning: 0.8,
    critical: 0.95,
    windowMinutes: 10,
    lowerIsWorse: false,
    enabled: true,
    ignored: false,
  },
]);

/** Renders a screen that registers its page, and the Assistant's state beside it. */
function renderPage(initial: { data: number; thing: string }) {
  return renderHook(
    ({ data, thing }) => {
      useAssistantPage(entry, data, thing);

      return useAssistant();
    },
    { initialProps: initial },
  );
}

describe("useAssistantPage", () => {
  afterEach(() => resetAssistantForTests());

  it("keeps the limits, the numbers and the open note when the screen's data refreshes", () => {
    const { result, rerender } = renderPage({ data: 1, thing: "database::a" });

    act(() => {
      assistantActions.setOpen(true);
      assistantActions.setLimits(limits);
      assistantActions.setMarks(true);
      assistantActions.setTip("state");
    });

    rerender({ data: 2, thing: "database::a" });

    expect(result.current.page?.data).toBe(2);
    expect(result.current.limits.of("db-cpu")?.warning).toBe(0.8);
    expect(result.current.marks).toBe(true);
    expect(result.current.tip).toBe("state");
  });

  it("forgets the limits and the numbers when the page turns to another thing", () => {
    const { result, rerender } = renderPage({ data: 1, thing: "database::a" });

    act(() => {
      assistantActions.setLimits(limits);
      assistantActions.setMarks(true);
    });

    rerender({ data: 1, thing: "database::b" });

    expect(result.current.page?.thing).toBe("database::b");
    expect(result.current.limits.of("db-cpu")).toBeUndefined();
    expect(result.current.marks).toBe(false);
  });
});
