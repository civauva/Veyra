import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import type { Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { ListsPanel } from "./ListsPanel";

const person: Session = {
  id: "1",
  email: "ana@example.com",
  displayName: "Ana",
  role: "Viewer",
  timeZone: null,
  look: { chosen: null, default: "console", mayChoose: true },
};

/** The panel with a session that keeps the choice, as the provider does, and records what it was asked. */
function Kept({ asked }: { asked: (open: boolean) => void }) {
  const [session, setSession] = useState(person);

  return (
    <SignedIn
      session={session}
      actions={{
        setOpenOnlyItem: async (open: boolean) => {
          asked(open);
          setSession((current) => ({ ...current, openOnlyItem: open }));
        },
      }}
    >
      <ListsPanel />
    </SignedIn>
  );
}

describe("ListsPanel", () => {
  it("ListsPanel_NewPerson_ListsEvenTheOnlyItem", () => {
    render(<Kept asked={vi.fn()} />);

    expect(screen.getByRole("switch", { name: "Open the only item directly" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  it("ListsPanel_Switch_KeepsTheChoiceOnTheAccount", async () => {
    const asked = vi.fn();
    render(<Kept asked={asked} />);
    const choice = screen.getByRole("switch", { name: "Open the only item directly" });

    await userEvent.click(choice);

    expect(asked).toHaveBeenCalledWith(true);
    expect(choice).toHaveAttribute("aria-checked", "true");

    await userEvent.click(choice);

    expect(asked).toHaveBeenLastCalledWith(false);
    expect(choice).toHaveAttribute("aria-checked", "false");
  });

  it("ListsPanel_NotKept_SaysSo", async () => {
    render(
      <SignedIn
        session={person}
        actions={{
          setOpenOnlyItem: () => Promise.reject(new Error("The server is away")),
        }}
      >
        <ListsPanel />
      </SignedIn>,
    );

    await userEvent.click(screen.getByRole("switch", { name: "Open the only item directly" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The server is away");
  });
});
