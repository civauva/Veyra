import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { assistantActions, resetAssistantForTests, useAssistant, useAssistantPage } from "./assistantStore";
import { Limits, type AssistantEntry } from "./entry";
import { Embedded } from "../ui/embedded";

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

  it("keeps the limits and the walk when the screen's data refreshes", () => {
    const { result, rerender } = renderPage({ data: 1, thing: "database::a" });

    act(() => {
      assistantActions.setOpen(true);
      assistantActions.setLimits(limits);
      assistantActions.setTip("state");
    });

    rerender({ data: 2, thing: "database::a" });

    expect(result.current.page?.data).toBe(2);
    expect(result.current.limits.of("db-cpu")?.warning).toBe(0.8);
    expect(result.current.tip).toBe("state");
  });

  it("takes data equal to what it holds as the same, so a screen that builds it anew on every draw does not loop", () => {
    // As the Services list in Simple: the screen reads the shell, which the Assistant draws again on every change, and
    // builds its reading anew each time. Taking an equal reading as new would draw it again, without end (VEY-260).
    const { result } = renderHook(() => {
      useAssistantPage(
        entry as unknown as AssistantEntry<{ total: number; fine: number }>,
        { total: 3, fine: 2 },
        null,
      );

      return useAssistant();
    });

    expect(result.current.page?.data).toEqual({ total: 3, fine: 2 });
  });

  it("forgets the limits and the walk when the page turns to another thing", () => {
    const { result, rerender } = renderPage({ data: 1, thing: "database::a" });

    act(() => {
      assistantActions.setLimits(limits);
      assistantActions.setTip("state");
    });

    rerender({ data: 1, thing: "database::b" });

    expect(result.current.page?.thing).toBe("database::b");
    expect(result.current.limits.of("db-cpu")).toBeUndefined();
    expect(result.current.tip).toBeNull();
  });

  it("leaves the page alone when a page drawn inside it has an entry of its own", () => {
    const inner = { ...entry, route: "service" } as AssistantEntry<number>;
    const { result } = renderHook(() => {
      useAssistantPage(entry, 1, null);

      return useAssistant();
    });

    renderHook(() => useAssistantPage(inner, 2, "service::a"), {
      wrapper: ({ children }: { children: ReactNode }) => <Embedded params={{ service: "a" }}>{children}</Embedded>,
    });

    expect(result.current.page?.entry.route).toBe("database");
    expect(result.current.page?.data).toBe(1);
  });
});
