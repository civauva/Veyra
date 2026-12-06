import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { describe, expect, it } from "vitest";

import type { Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { fromMenu } from "../ui/wayBack";
import { useOpenOnlyItem } from "./useOpenOnlyItem";

const person: Session = {
  id: "1",
  email: "ana@example.com",
  displayName: "Ana",
  role: "Viewer",
  timeZone: null,
  look: { chosen: null, default: "console", mayChoose: true },
  openOnlyItem: true,
};

/** A list as the screens draw one: the hook gets the only item's page, or null while there is not exactly one. */
function List({ only }: { only: string | null }) {
  useOpenOnlyItem(only);

  return <h1>The list</h1>;
}

/** The page the list may open, saying how it was reached. */
function Item() {
  const location = useLocation();

  return <h1>{`The item${location.search} ${JSON.stringify(location.state)}`}</h1>;
}

/**
 * Renders the list at `/databases`, opened as the given way.
 *
 * @param session - The signed-in person.
 * @param only - The only item's page, or null.
 * @param state - The way the list was opened: the menu's state, or none.
 */
function show(session: Session, only: string | null, state: unknown = fromMenu) {
  return render(
    <SignedIn session={session}>
      <MemoryRouter initialEntries={[{ pathname: "/databases", search: "?range=6h", state }]}>
        <Routes>
          <Route path="/databases" element={<List only={only} />} />
          <Route path="/databases/:engine/:server" element={<Item />} />
        </Routes>
      </MemoryRouter>
    </SignedIn>,
  );
}

describe("useOpenOnlyItem", () => {
  it("useOpenOnlyItem_OnAndOneItemFromTheMenu_OpensItInsteadOfTheList", async () => {
    show(person, "/databases/microsoft.sql_server/sql-01?range=6h");

    // It replaces the list, and the page starts afresh as one opened from the menu does: no way back to a list never seen.
    expect(await screen.findByRole("heading", { name: /^The item\?range=6h/ })).toHaveTextContent(
      JSON.stringify(fromMenu),
    );
  });

  it("useOpenOnlyItem_Off_ListsTheOnlyItem", () => {
    show({ ...person, openOnlyItem: false }, "/databases/microsoft.sql_server/sql-01");

    expect(screen.getByRole("heading", { name: "The list" })).toBeInTheDocument();
  });

  it("useOpenOnlyItem_LeftOutByAnOlderServer_ListsTheOnlyItem", () => {
    const older: Session = { ...person };
    delete older.openOnlyItem;
    show(older, "/databases/microsoft.sql_server/sql-01");

    expect(screen.getByRole("heading", { name: "The list" })).toBeInTheDocument();
  });

  it("useOpenOnlyItem_NotFromTheMenu_ListsTheOnlyItem", () => {
    // Back from the item, a trail, or a link elsewhere: the person came for the list.
    show(person, "/databases/microsoft.sql_server/sql-01", null);

    expect(screen.getByRole("heading", { name: "The list" })).toBeInTheDocument();
  });

  it("useOpenOnlyItem_NotExactlyOne_ListsThem", () => {
    show(person, null);

    expect(screen.getByRole("heading", { name: "The list" })).toBeInTheDocument();
  });
});
