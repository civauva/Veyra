import { act, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BusyBox } from "./BusyBox";

describe("BusyBox", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("BusyBox_Page_SaysPleaseWaitAndWhatIsStartingAsAStatus", () => {
    render(<BusyBox message="Reading the trace…" />);
    const status = screen.getByRole("status");

    expect(status).toHaveClass("busy-box", "busy-box-page");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(within(status).getByRole("heading", { name: "Please wait" })).toBeInTheDocument();
    expect(status).toHaveTextContent("Reading the trace…");
    expect(status.querySelector(".pulse-mark-large")).not.toBeNull();
  });

  it("BusyBox_NoSteps_CountsTheSecondsOnOneLine", () => {
    render(<BusyBox message="Opening the city…" />);
    const line = screen.getByText("Starting…").closest("li");

    expect(line).not.toHaveTextContent(" s");

    act(() => {
      vi.advanceTimersByTime(3000);
    });

    expect(line).toHaveTextContent("3 s");
  });

  it("BusyBox_Steps_MarksEachStepDoneNowOrNextWithItsSeconds", () => {
    render(
      <BusyBox
        message="Starting the SQL Server probe on sql-prod-01…"
        steps={[
          { label: "Reached the agent", state: "done", seconds: 0.8 },
          { label: "Signing in to sql-prod-01", state: "now", seconds: 2.4 },
          { label: "Reading its modules", state: "next" },
        ]}
      />,
    );
    const items = screen.getAllByRole("listitem");

    expect(items.map((item) => item.className)).toEqual(["busy-step-done", "busy-step-now", "busy-step-next"]);
    expect(items[0]).toHaveTextContent("Reached the agent0.8 s");
    expect(items[1]).toHaveTextContent("Signing in to sql-prod-012.4 s");
    expect(items[1]).toHaveAttribute("aria-current", "step");
    expect(items[2]).toHaveTextContent(/^Reading its modules$/);
    expect(screen.queryByText("Starting…")).toBeNull();
  });

  it("BusyBox_Inline_ShowsTheSmallMarkBesideTheMessageAndItsDetail", () => {
    render(<BusyBox variant="inline" message="Reading the dependencies…" detail="Usually a second or two." />);
    const status = screen.getByRole("status");

    expect(status).toHaveClass("busy-box-inline");
    expect(status.querySelector(".pulse-mark-small")).not.toBeNull();
    expect(within(status).queryByRole("heading")).toBeNull();
    expect(status).toHaveTextContent("Reading the dependencies…Usually a second or two.");
  });

  it("BusyBox_Unmounted_StopsCounting", () => {
    const { unmount } = render(<BusyBox message="Opening…" />);

    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });
});
