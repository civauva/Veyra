import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SignedIn } from "../test/signedIn";
import { adminAccess, previewSession, sessionWith, settingsViewerAccess } from "../users/testAccess";
import { ReadOnlyFieldset } from "./ReadOnlyFieldset";
import { ReadOnlyNotice } from "./ReadOnlyNotice";

function Screen() {
  return (
    <>
      <ReadOnlyNotice />
      <ReadOnlyFieldset>
        <input aria-label="Keep" defaultValue="14" />
        <button type="button">Reset</button>
      </ReadOnlyFieldset>
    </>
  );
}

describe("ReadOnlyNotice and ReadOnlyFieldset", () => {
  it("say only Admins change it, and switch the controls off while keeping their values, for a person who may only view", () => {
    render(
      <SignedIn session={sessionWith("Editor", settingsViewerAccess)}>
        <Screen />
      </SignedIn>,
    );

    expect(screen.getByRole("note")).toHaveTextContent("Only Admins change these settings.");
    expect(screen.getByRole("textbox", { name: "Keep" })).toHaveValue("14");
    expect(screen.getByRole("textbox", { name: "Keep" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reset" })).toBeDisabled();
  });

  it("say a preview changes nothing", () => {
    render(
      <SignedIn session={previewSession()}>
        <Screen />
      </SignedIn>,
    );

    expect(screen.getByRole("note")).toHaveTextContent("Read-only preview — nothing can be changed.");
    expect(screen.getByRole("button", { name: "Reset" })).toBeDisabled();
  });

  it("show nothing and leave every control on for an Admin, without a fieldset around them", () => {
    const { container } = render(
      <SignedIn session={sessionWith("Admin", adminAccess)}>
        <Screen />
      </SignedIn>,
    );

    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset" })).toBeEnabled();
    expect(container.querySelector("fieldset")).toBeNull();
  });

  it("leave every control on outside a session, as in a screen's own test", () => {
    render(<Screen />);

    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Keep" })).toBeEnabled();
  });
});
