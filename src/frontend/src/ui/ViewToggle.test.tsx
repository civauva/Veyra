import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { keepToSimple, ShowInAdvanced, useViewMode, ViewSwitch, ViewToggle } from "./ViewToggle";

/** Shows the mode a component sees, as a screen would. */
function Reader() {
  const [mode] = useViewMode();

  return <p>Showing {mode}</p>;
}

beforeEach(() => localStorage.clear());

describe("ViewToggle", () => {
  it("starts Simple", () => {
    render(<ViewToggle />);

    expect(screen.getByRole("button", { name: "Simple" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Advanced" })).toHaveAttribute("aria-pressed", "false");
  });

  it("switches every screen at once and remembers the choice", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <>
        <ViewToggle />
        <Reader />
      </>,
    );

    await user.click(screen.getByRole("button", { name: "Advanced" }));

    expect(screen.getByText("Showing advanced")).toBeVisible();
    unmount();
    render(<Reader />);
    expect(screen.getByText("Showing advanced")).toBeVisible();
  });

  it("is a named group a keyboard can reach", () => {
    render(<ViewToggle />);

    expect(screen.getByRole("group", { name: "View" })).toBeVisible();
  });
});

describe("ViewSwitch", () => {
  it("ViewSwitch_Untouched_NamesTheSimpleView", () => {
    render(<ViewSwitch />);

    expect(screen.getByRole("button", { name: "Simple view" })).toHaveAttribute("aria-expanded", "false");
  });

  it("ViewSwitch_AdvancedChosen_SwitchesEveryScreenAndBack", async () => {
    const user = userEvent.setup();
    render(
      <>
        <ViewSwitch />
        <Reader />
      </>,
    );

    await user.click(screen.getByRole("button", { name: "Simple view" }));
    expect(screen.getByRole("menuitemradio", { name: /^Simple/ })).toHaveFocus();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(screen.getByText("Showing advanced")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Advanced view" }));
    await user.click(screen.getByRole("menuitemradio", { name: /^Simple/ }));
    expect(screen.getByText("Showing simple")).toBeVisible();
  });

  it("ViewSwitch_Escape_ClosesTheMenuAndKeepsTheView", async () => {
    const user = userEvent.setup();
    render(<ViewSwitch />);

    await user.click(screen.getByRole("button", { name: "Simple view" }));
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Simple view" })).toHaveFocus();
  });
});

describe("keepToSimple", () => {
  afterEach(() => keepToSimple(false, true));

  it("keepToSimple_TeamsKeepThePersonToSimple_HidesTheToggleAndForcesSimple", () => {
    // The person's own choice in this browser was Advanced (ADR 0047).
    localStorage.setItem("veyra.view", "advanced");
    render(
      <>
        <ViewToggle />
        <ViewSwitch />
        <Reader />
      </>,
    );
    expect(screen.getByText("Showing advanced")).toBeVisible();

    act(() => keepToSimple(true, true));

    expect(screen.queryByRole("group", { name: "View" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /view$/ })).not.toBeInTheDocument();
    expect(screen.getByText("Showing simple")).toBeVisible();
    // The choice kept in the browser is left alone, for whoever signs in here next.
    expect(localStorage.getItem("veyra.view")).toBe("advanced");
  });

  it("keepToSimple_Released_ShowsTheToggleAndTheChoiceAgain", () => {
    localStorage.setItem("veyra.view", "advanced");
    keepToSimple(true, false);
    render(
      <>
        <ViewToggle />
        <Reader />
      </>,
    );
    expect(screen.getByText("Showing simple")).toBeVisible();

    act(() => keepToSimple(false, true));

    expect(screen.getByRole("button", { name: "Advanced" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Showing advanced")).toBeVisible();
  });
});

describe("ShowInAdvanced", () => {
  afterEach(() => keepToSimple(false, true));

  /** Shows the view, so a test can see the button switch it. */
  function Mode() {
    const [mode] = useViewMode();

    return <output aria-label="View">{mode}</output>;
  }

  it("ShowInAdvanced_Simple_SwitchesToAdvancedAndThenDrawsNothing", async () => {
    localStorage.setItem("veyra.view", "simple");
    render(
      <>
        <ShowInAdvanced>Show them</ShowInAdvanced>
        <Mode />
      </>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Show them" }));

    expect(screen.getByRole("status", { name: "View" })).toHaveTextContent("advanced");
    expect(screen.queryByRole("button", { name: "Show them" })).not.toBeInTheDocument();
  });

  it("ShowInAdvanced_KeptToSimple_DrawsNothing", () => {
    keepToSimple(true, false);
    render(<ShowInAdvanced>Show them</ShowInAdvanced>);

    expect(screen.queryByRole("button", { name: "Show them" })).not.toBeInTheDocument();
  });
});
