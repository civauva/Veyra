import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";

import type { Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { HiddenPanels, PanelsToggle, useEmptyPanels } from "./EmptyPanels";

const person: Session = {
  id: "1",
  email: "ana@example.com",
  displayName: "Ana",
  role: "Viewer",
  timeZone: null,
  look: { chosen: null, default: "console", mayChoose: true },
};

/** A dashboard as a page draws one: its root says whether to hide, its panels say when they are empty. */
function Dashboard({ empty = ["Waits", "Backups"] }: { empty?: string[] }) {
  const { panels } = useEmptyPanels();
  const root = useRef<HTMLDivElement>(null);

  return (
    <div ref={root} data-panels={panels}>
      <PanelsToggle />
      {["Waits", "Backups", "Storage"].map((name) => (
        <section key={name} data-panel>
          <h2>{name}</h2>
          {empty.includes(name) ? <p data-panel-empty>Nothing in the range.</p> : <p>Rows</p>}
        </section>
      ))}
      <HiddenPanels root={root} />
    </div>
  );
}

describe("empty panels", () => {
  it("PanelsToggle_NewPerson_HidesEmptyPanels", () => {
    render(
      <SignedIn session={person}>
        <Dashboard />
      </SignedIn>,
    );

    expect(screen.getByRole("button", { name: "Hide empty panels" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Show all panels" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("group", { name: "Empty panels" }).closest("[data-panels]")).toHaveAttribute(
      "data-panels",
      "hide",
    );
  });

  it("PanelsToggle_ShowAll_KeepsTheChoiceOnTheAccount", async () => {
    const user = userEvent.setup();
    const setShowEmptyPanels = vi.fn().mockResolvedValue(undefined);

    /** Answers the action as the session provider would: the session keeps the choice. */
    function Remembering() {
      const [shown, setShown] = useState(false);

      return (
        <SignedIn
          session={{ ...person, showEmptyPanels: shown }}
          actions={{
            setShowEmptyPanels: async (showEmpty: boolean) => {
              setShown(showEmpty);
              await setShowEmptyPanels(showEmpty);
            },
          }}
        >
          <Dashboard />
        </SignedIn>
      );
    }

    render(<Remembering />);
    await user.click(screen.getByRole("button", { name: "Show all panels" }));

    expect(setShowEmptyPanels).toHaveBeenCalledWith(true);
    expect(screen.getByRole("button", { name: "Show all panels" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("group", { name: "Empty panels" }).closest("[data-panels]")).toHaveAttribute(
      "data-panels",
      "all",
    );
  });

  it("HiddenPanels_TwoEmpty_SaysHowManyAndShowsThemAll", async () => {
    const user = userEvent.setup();
    const setShowEmptyPanels = vi.fn().mockResolvedValue(undefined);
    render(
      <SignedIn session={person} actions={{ setShowEmptyPanels }}>
        <Dashboard />
      </SignedIn>,
    );

    const note = await screen.findByRole("status");
    expect(note).toHaveTextContent("2 empty panels hidden");
    await user.click(screen.getByRole("button", { name: "Show all" }));

    expect(setShowEmptyPanels).toHaveBeenCalledWith(true);
  });

  it("HiddenPanels_NoneEmpty_SaysNothing", async () => {
    render(
      <SignedIn session={person}>
        <Dashboard empty={[]} />
      </SignedIn>,
    );

    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
  });

  it("HiddenPanels_ShowingAll_SaysNothing", async () => {
    render(
      <SignedIn session={{ ...person, showEmptyPanels: true }}>
        <Dashboard />
      </SignedIn>,
    );

    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
  });

  it("useEmptyPanels_NoSession_HidesAndSwitchesForThisVisit", async () => {
    const user = userEvent.setup();
    render(<Dashboard />);

    await user.click(screen.getByRole("button", { name: "Show all panels" }));

    expect(screen.getByRole("button", { name: "Show all panels" })).toHaveAttribute("aria-pressed", "true");
  });
});
