import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { SideSplitter, useSideWidth } from "./SideSplitter";

const key = "veyra.test.side";

function Harness() {
  const [width, setWidth, reset] = useSideWidth(key, { initial: 360, min: 280, max: 720 });
  return (
    <div>
      <SideSplitter
        label="Resize the side panel"
        width={width}
        min={280}
        max={720}
        onWidth={setWidth}
        onReset={reset}
      />
      <output>{width}</output>
    </div>
  );
}

describe("SideSplitter", () => {
  beforeEach(() => localStorage.clear());

  it("says what it is, its width, and how to use it", () => {
    render(<Harness />);

    const splitter = screen.getByRole("separator", { name: "Resize the side panel" });
    expect(splitter).toHaveAttribute("aria-orientation", "vertical");
    expect(splitter).toHaveAttribute("aria-valuenow", "360");
    expect(splitter).toHaveAttribute("aria-valuemin", "280");
    expect(splitter).toHaveAttribute("aria-valuemax", "720");
    expect(splitter.getAttribute("title")).toMatch(/Drag.*arrow keys.*Double-click/);
  });

  it("widens with the left arrow, narrows with the right, and stops at its ends", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const splitter = screen.getByRole("separator");
    splitter.focus();

    await user.keyboard("{ArrowLeft}");
    expect(splitter).toHaveAttribute("aria-valuenow", "392");

    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(splitter).toHaveAttribute("aria-valuenow", "328");

    await user.keyboard("{Home}");
    expect(splitter).toHaveAttribute("aria-valuenow", "280");

    await user.keyboard("{End}");
    expect(splitter).toHaveAttribute("aria-valuenow", "720");
  });

  it("follows a drag: leftwards widens the panel on the right", () => {
    render(<Harness />);
    const splitter = screen.getByRole("separator");

    fireEvent.pointerDown(splitter, { clientX: 1000, pointerId: 1, button: 0 });
    fireEvent.pointerMove(splitter, { clientX: 900, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(splitter, { clientX: 900, pointerId: 1 });

    expect(splitter).toHaveAttribute("aria-valuenow", "460");
  });

  it("never goes past 60% of the space it divides, which the layout allows at most", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    // The harness's own div is the splitter's parent: give it the room.
    const splitter = screen.getByRole("separator");
    Object.defineProperty(splitter.parentElement as HTMLElement, "clientWidth", { value: 1000 });
    splitter.focus();

    await user.keyboard("{End}");
    expect(splitter).toHaveAttribute("aria-valuemax", "600");
    expect(splitter).toHaveAttribute("aria-valuenow", "600");

    // The first step back is a step the panel takes.
    await user.keyboard("{ArrowRight}");
    expect(splitter).toHaveAttribute("aria-valuenow", "568");
  });

  it("stops following the pointer once no button is held", () => {
    render(<Harness />);
    const splitter = screen.getByRole("separator");

    fireEvent.pointerDown(splitter, { clientX: 1000, pointerId: 1, button: 0 });
    fireEvent.pointerMove(splitter, { clientX: 960, pointerId: 1, buttons: 0 });
    fireEvent.pointerMove(splitter, { clientX: 900, pointerId: 1, buttons: 0 });

    expect(splitter).toHaveAttribute("aria-valuenow", "360");
  });

  it("keeps the width in this browser, and a double-click puts it back", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Harness />);
    screen.getByRole("separator").focus();
    await user.keyboard("{ArrowLeft}");
    unmount();

    render(<Harness />);
    const splitter = screen.getByRole("separator");
    expect(splitter).toHaveAttribute("aria-valuenow", "392");

    await user.dblClick(splitter);
    expect(splitter).toHaveAttribute("aria-valuenow", "360");
  });
});
