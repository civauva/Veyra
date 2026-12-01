import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useZoom } from "./useZoom";
import { ZoomCanvas, ZoomTools } from "./ZoomCanvas";

/** A drawing that says the zoom it was drawn at, as the dependency map draws itself. */
function renderDrawing(width = 1000, height = 400) {
  return render(
    <ZoomCanvas label="Dependency map" size={{ width, height }}>
      {(zoom) => <p>drawn at {zoom}</p>}
    </ZoomCanvas>,
  );
}

/** Gives every element the width a browser would, which jsdom leaves at 0. */
function roomOf(width: number) {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
}

const zoomShown = () => screen.getByRole("group", { name: "Zoom" }).querySelector(".zc-zoom")?.textContent;

describe("ZoomCanvas", () => {
  afterEach(() => vi.restoreAllMocks());

  it("ZoomCanvas_SmallContent_OpensAtItsOwnSize", () => {
    roomOf(1600);
    renderDrawing(600, 300);

    expect(zoomShown()).toBe("100%");
    expect(screen.getByText("drawn at 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "true");
  });

  it("ZoomCanvas_OpensAt_OpensAtActualSizeWithThePointInTheMiddle", () => {
    roomOf(400);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(300);
    // jsdom keeps no scroll, so the scroll set last is recorded.
    const scrolled = { left: 0, top: 0 };
    vi.spyOn(Element.prototype, "scrollLeft", "set").mockImplementation((value: number) => {
      scrolled.left = value;
    });
    vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation((value: number) => {
      scrolled.top = value;
    });
    render(
      <ZoomCanvas label="City" size={{ width: 2000, height: 1200 }} opensAt={{ x: 900, y: 500 }}>
        {(zoom) => <p>drawn at {zoom}</p>}
      </ZoomCanvas>,
    );

    expect(zoomShown()).toBe("100%");
    expect(scrolled).toEqual({ left: 700, top: 350 });
  });

  it("ZoomCanvas_WideContent_OpensFittedToTheWidth", () => {
    roomOf(500);
    renderDrawing(1000, 400);

    expect(zoomShown()).toBe("50%");
    expect(screen.getByText("drawn at 0.5")).toBeInTheDocument();
  });

  it("ZoomCanvas_Buttons_StepInAndOutAndBack", async () => {
    const user = userEvent.setup();
    roomOf(500);
    renderDrawing(1000, 400);

    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(zoomShown()).toBe("67%");
    expect(screen.getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "false");

    await user.click(screen.getByRole("button", { name: "Actual size" }));
    expect(zoomShown()).toBe("100%");

    await user.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(zoomShown()).toBe("90%");

    await user.click(screen.getByRole("button", { name: "Fit" }));
    expect(zoomShown()).toBe("50%");
  });

  it("ZoomCanvas_Keyboard_ZoomsFromTheCanvas", async () => {
    const user = userEvent.setup();
    roomOf(500);
    renderDrawing(1000, 400);

    screen.getByRole("group", { name: "Dependency map canvas" }).focus();
    await user.keyboard("+");
    expect(zoomShown()).toBe("67%");

    await user.keyboard("0");
    expect(zoomShown()).toBe("100%");

    await user.keyboard("-");
    expect(zoomShown()).toBe("90%");

    await user.keyboard("f");
    expect(zoomShown()).toBe("50%");
  });

  it("ZoomCanvas_CtrlWheel_Zooms_AndAPlainWheelScrollsThePage", () => {
    roomOf(500);
    renderDrawing(1000, 400);
    const canvas = screen.getByRole("group", { name: "Dependency map canvas" });

    expect(fireEvent.wheel(canvas, { deltaY: 100 })).toBe(true);
    expect(zoomShown()).toBe("50%");

    // Pinching a touchpad sends the same: the wheel with Ctrl.
    expect(fireEvent.wheel(canvas, { deltaY: -100, ctrlKey: true })).toBe(false);
    expect(zoomShown()).not.toBe("50%");
  });

  it("ZoomTools_ApartFromTheCanvas_ZoomItAndTheCanvasShowsNoButtonsOfItsOwn", async () => {
    // As a tile puts them in its header, beside Expand, where they cover nothing.
    function Tile() {
      const zoom = useZoom();

      return (
        <section>
          <header>
            <ZoomTools zoom={zoom} />
          </header>
          <ZoomCanvas label="Dependency map" size={{ width: 1000, height: 400 }} zoom={zoom}>
            {(drawn) => <p>drawn at {drawn}</p>}
          </ZoomCanvas>
        </section>
      );
    }

    const user = userEvent.setup();
    roomOf(500);
    render(<Tile />);

    expect(screen.getAllByRole("group", { name: "Zoom" })).toHaveLength(1);
    expect(screen.getByText("drawn at 0.5")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Zoom in" }));

    expect(screen.getByText("drawn at 0.67")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Zoom" }).closest("header")).not.toBeNull();
  });

  it("ZoomCanvas_MeasuredContent_IsScaledAndShrinksBelowItsWidth", () => {
    roomOf(400);
    render(
      <ZoomCanvas label="Data flow" contentWidth={1200} plainBelow={600}>
        <p>the flow</p>
      </ZoomCanvas>,
    );

    // Narrower than it can be read scaled: the flow reflows instead, with no zoom.
    expect(screen.getByText("the flow")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Zoom" })).not.toBeInTheDocument();
  });

  it("ZoomCanvas_MeasuredContent_WideEnough_OffersZoom", () => {
    roomOf(900);
    render(
      <ZoomCanvas label="Data flow" contentWidth={1200} plainBelow={600}>
        <p>the flow</p>
      </ZoomCanvas>,
    );

    expect(screen.getByText("the flow").closest(".zc-content")).toHaveStyle({ width: "1200px" });
    expect(screen.getByRole("group", { name: "Zoom" })).toBeInTheDocument();
  });
});
