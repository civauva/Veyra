import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { filtersFromSearch } from "../../../traces/traceFilters";
import { TraceColumnHeader } from "./TraceColumnHeader";

/** Draws the Duration heading with its funnel at a height of the window. */
function renderAt(top: number) {
  render(
    <table>
      <thead>
        <tr>
          <TraceColumnHeader
            column="duration"
            label="Duration"
            filters={filtersFromSearch(new URLSearchParams())}
            services={[]}
            onChange={vi.fn()}
          />
        </tr>
      </thead>
    </table>,
  );

  const funnel = screen.getByRole("button", { name: "Filter duration" });
  vi.spyOn(funnel, "getBoundingClientRect").mockReturnValue(new DOMRect(300, top, 16, 16));

  return funnel;
}

describe("TraceColumnHeader", () => {
  it("TraceColumnHeader_RoomBelow_OpensTheFilterUnderTheFunnelWithinTheWindow", async () => {
    await userEvent.setup().click(renderAt(100));

    const panel = screen.getByRole("dialog", { name: "Filter duration" });

    expect(panel.style.top).toBe("122px");
    expect(panel.style.maxHeight).toBe(`${window.innerHeight - 122 - 8}px`);
  });

  it("TraceColumnHeader_NoRoomBelow_OpensTheFilterAboveTheFunnel", async () => {
    await userEvent.setup().click(renderAt(window.innerHeight - 40));

    const panel = screen.getByRole("dialog", { name: "Filter duration" });

    expect(panel.style.top).toBe("");
    expect(panel.style.bottom).toBe("46px");
    expect(panel.style.maxHeight).toBe(`${window.innerHeight - 40 - 6 - 8}px`);
  });
});
