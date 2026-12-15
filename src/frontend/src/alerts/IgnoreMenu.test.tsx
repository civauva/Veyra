import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import type { Role } from "../api/types";
import { SessionProvider } from "../session/SessionProvider";
import { IgnoreMenu } from "./IgnoreMenu";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { setupStatus: vi.fn(), currentSession: vi.fn(), ignoreAlert: vi.fn() } };
});

const line = { rule: "disk-space", kind: "host", name: "web-01", part: "/boot" } as const;

function signIn(role: Role) {
  vi.mocked(api.currentSession).mockResolvedValue({
    id: "1",
    email: "ana@example.com",
    displayName: "Ana",
    role,
    timeZone: null,
    look: { chosen: null, default: "console", mayChoose: true },
  });
}

function renderMenu(onIgnored = vi.fn()) {
  render(
    <SessionProvider>
      <MemoryRouter>
        <IgnoreMenu line={line} onIgnored={onIgnored} />
      </MemoryRouter>
    </SessionProvider>,
  );

  return onIgnored;
}

beforeEach(() => {
  vi.mocked(api.setupStatus).mockResolvedValue({ required: false });
  vi.mocked(api.ignoreAlert).mockResolvedValue({
    id: "i1",
    rule: "disk-space",
    kind: "host",
    name: "web-01",
    part: "/boot",
    until: null,
    at: "2026-11-27T12:00:00Z",
    by: "Ana",
  });
});

describe("IgnoreMenu", () => {
  it("IgnoreMenu_EditorChoosesTheLineForADay_AsksTheServerAndTellsTheScreens", async () => {
    signIn("Editor");
    const changed = vi.fn();
    window.addEventListener("veyra:alerts-changed", changed);
    const onIgnored = renderMenu();
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Ignore this alert" }));
    await user.click(screen.getByRole("radio", { name: "1 day" }));
    await user.click(screen.getByRole("button", { name: /Ignore this line/ }));

    await waitFor(() => expect(onIgnored).toHaveBeenCalled());
    expect(api.ignoreAlert).toHaveBeenCalledWith({ ...line, hours: 24 });
    expect(changed).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    window.removeEventListener("veyra:alerts-changed", changed);
  });

  it("IgnoreMenu_WholeTargetUntilUndone_SendsNoPartAndNoHours", async () => {
    signIn("Editor");
    renderMenu();
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Ignore this alert" }));
    expect(screen.getByRole("radio", { name: "Until I undo it" })).toBeChecked();
    await user.click(screen.getByRole("button", { name: /Ignore disk space on web-01/ }));

    await waitFor(() => expect(api.ignoreAlert).toHaveBeenCalledWith({ ...line, part: null, hours: null }));
  });

  it("IgnoreMenu_Editor_HasNoWayToTurnTheRuleOffEverywhere", async () => {
    signIn("Editor");
    renderMenu();
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Ignore this alert" }));

    expect(screen.queryByRole("link", { name: /everywhere/ })).not.toBeInTheDocument();
  });

  it("IgnoreMenu_Admin_TurnsTheRuleOffEverywhereInSettings", async () => {
    signIn("Admin");
    renderMenu();
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Ignore this alert" }));

    expect(screen.getByRole("link", { name: /Turn off disk space everywhere/ })).toHaveAttribute(
      "href",
      "/settings?section=Rules&rule=disk-space",
    );
  });

  it("IgnoreMenu_LateScrollThatLeavesTheButtonWhereItWas_StaysOpen", async () => {
    // A phone scrolls the button into view before the tap, and that scroll's event can arrive after the menu opened.
    signIn("Editor");
    renderMenu();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Ignore this alert" }));

    fireEvent.scroll(document);

    expect(screen.getByRole("dialog", { name: "Ignore this alert" })).toBeVisible();
  });

  it("IgnoreMenu_ScrollThatMovesTheButton_Closes", async () => {
    signIn("Editor");
    renderMenu();
    const user = userEvent.setup();
    const button = await screen.findByRole("button", { name: "Ignore this alert" });
    await user.click(button);

    vi.spyOn(button, "getBoundingClientRect").mockReturnValue(new DOMRect(0, -120, 40, 40));
    fireEvent.scroll(document);

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Ignore this alert" })).not.toBeInTheDocument());
  });

  it("IgnoreMenu_Viewer_ShowsNothing", async () => {
    signIn("Viewer");
    renderMenu();

    await waitFor(() => expect(api.currentSession).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Ignore this alert" })).not.toBeInTheDocument();
  });
});
