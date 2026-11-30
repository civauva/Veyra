import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";

import type { Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { marcoAccess } from "../users/testAccess";
import { PreviewBanner } from "./PreviewBanner";

/** Marco as an Admin previews him (ADR 0047). */
const previewed: Session = {
  id: "marco",
  email: "marco.rossi@example.com",
  displayName: "Marco Rossi",
  role: "Editor",
  timeZone: null,
  look: { chosen: null, default: "console", mayChoose: true },
  access: marcoAccess.access,
  previewBy: { id: "dana", displayName: "Dana Kim" },
};

/** Where the banner sent the Admin. */
function Where() {
  const location = useLocation();

  return <output aria-label="Address">{location.pathname}</output>;
}

function renderBanner(endViewAs: () => Promise<void>) {
  return render(
    <SignedIn session={previewed} actions={{ endViewAs }}>
      <MemoryRouter initialEntries={["/logs"]}>
        <PreviewBanner session={previewed} />
        <Routes>
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </SignedIn>,
  );
}

describe("PreviewBanner", () => {
  it("PreviewBanner_WhilePreviewing_SaysWhoseEyesTheirTeamsAndTheAdmin", () => {
    renderBanner(vi.fn(() => Promise.resolve()));

    const banner = screen.getByRole("region", { name: "Preview" });
    expect(banner).toHaveTextContent("Viewing as Marco Rossi");
    expect(banner).toHaveTextContent("DBA, Payments · read-only preview — what they see, nothing more");
    expect(banner).toHaveTextContent("Dana Kim, Admin");
    expect(document.documentElement).toHaveAttribute("data-preview");
  });

  it("PreviewBanner_Exit_EndsThePreviewAndReturnsToThePerson", async () => {
    const endViewAs = vi.fn(() => Promise.resolve());
    const user = userEvent.setup();
    const view = renderBanner(endViewAs);

    await user.click(screen.getByRole("button", { name: /Exit preview/ }));

    expect(endViewAs).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Address" })).toHaveTextContent("/users/people/marco"),
    );
    view.unmount();
    expect(document.documentElement).not.toHaveAttribute("data-preview");
  });

  it("PreviewBanner_ExitRefused_SaysWhy", async () => {
    const user = userEvent.setup();
    renderBanner(vi.fn(() => Promise.reject(new Error("Veyra could not be reached."))));

    await user.click(screen.getByRole("button", { name: /Exit preview/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Veyra could not be reached.");
  });
});
