import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Readout } from "./Readout";

/** Draws a readout beside a mark at a place across an instrument of a width. */
function at(x: number, width: number) {
  const { container } = render(
    <Readout title="14:00" lines={[{ name: "Requests", value: "12" }]} x={x} width={width} />,
  );

  return container.querySelector("[role=status]") as HTMLElement;
}

describe("Readout", () => {
  it("Readout_RoomOnTheRight_SitsRightOfTheMark", () => {
    expect(at(40, 350)).toHaveStyle({ left: "52px" });
  });

  it("Readout_NoRoomOnTheRight_TurnsLeftOfTheMarkBeforeItRunsOffTheEdge", () => {
    // A readout is up to 240 pixels wide: at 380 of 600 it would end at 632 on the right.
    expect(at(380, 600)).toHaveStyle({ right: "232px" });
    expect(at(300, 350)).toHaveStyle({ right: "62px" });
  });

  it("Readout_NoRoomOnEitherSide_StaysInsideA350PixelInstrument", () => {
    const tip = at(200, 350);

    expect(tip).toHaveStyle({ left: "106px", maxWidth: "342px" });
    expect(tip.style.right).toBe("");
  });
});
