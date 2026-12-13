import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { productionMap } from "./testTopologyMaps";
import { MiniMap } from "./TopologyMapEditTools";
import { noneSelected } from "./topologyMapTools";

describe("MiniMap", () => {
  it("MiniMap_ArrowRight_MovesTheViewAQuarterRight", () => {
    const onGo = vi.fn();
    render(
      <MiniMap map={productionMap} picked={noneSelected} view={{ x: 0, y: 0, width: 400, height: 200 }} onGo={onGo} />,
    );

    const mini = screen.getByRole("img", { name: /^Minimap/ });
    mini.focus();
    fireEvent.keyDown(mini, { key: "ArrowRight" });

    expect(onGo).toHaveBeenCalledWith({ x: 300, y: 100 });
  });
});
