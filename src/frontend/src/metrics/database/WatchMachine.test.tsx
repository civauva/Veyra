import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import type { Agent } from "../../api/types";
import type { WatchMachineState } from "./useWatchMachine";
import { WatchMachine } from "./WatchMachine";

const agent = { id: "a1", name: "Office", hostName: "PC-DRAZAN-2023" } as Agent;

function show(state: Partial<WatchMachineState>) {
  const full: WatchMachineState = { offer: null, watching: null, saving: false, error: null, watch: vi.fn(), ...state };
  render(
    <MemoryRouter>
      <WatchMachine state={full} />
    </MemoryRouter>,
  );

  return full;
}

describe("WatchMachine", () => {
  it("offers the machine and watches it in one click", () => {
    const state = show({ offer: { agent, hostName: "PC-DRAZAN-2023" } });

    expect(screen.getByRole("heading", { name: /Watch the machine PC-DRAZAN-2023 too/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Watch machine" }));

    expect(state.watch).toHaveBeenCalledOnce();
  });

  it("says where the machine's page is once it is watched", () => {
    show({ watching: "PC-DRAZAN-2023" });

    expect(screen.getByRole("status")).toHaveTextContent("Veyra now watches PC-DRAZAN-2023");
    expect(screen.getByRole("link", { name: "its page" })).toHaveAttribute("href", "/metrics/hosts/PC-DRAZAN-2023");
  });

  it("says what went wrong, and shows nothing without an offer", () => {
    const { container } = render(
      <MemoryRouter>
        <WatchMachine state={{ offer: null, watching: null, saving: false, error: null, watch: vi.fn() }} />
      </MemoryRouter>,
    );
    expect(container).toBeEmptyDOMElement();

    show({ offer: { agent, hostName: "PC-DRAZAN-2023" }, error: "Forbidden" });
    expect(screen.getByRole("alert")).toHaveTextContent("Could not change the agent: Forbidden");
  });
});
