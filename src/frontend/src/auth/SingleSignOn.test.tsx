import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api } from "../api/client";
import { SessionContext } from "../session/SessionContext";
import { SingleSignOnTest } from "../settings/SingleSignOnTest";
import { SignInScreen } from "./SignInScreen";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return { ...original, api: { singleSignOnOffer: vi.fn(), singleSignOnTest: vi.fn() } };
});

function showSignIn() {
  render(
    <SessionContext.Provider
      value={
        {
          state: { status: "signedOut" },
          signIn: vi.fn(),
          completeSignIn: vi.fn(),
          signOut: vi.fn(),
          refresh: vi.fn(),
        } as never
      }
    >
      <SignInScreen />
    </SessionContext.Provider>,
  );
}

beforeEach(() => {
  vi.mocked(api.singleSignOnOffer).mockResolvedValue({ enabled: true, name: "Microsoft" });
});

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("single sign-on on the sign-in page (VEY-13)", () => {
  it("offers the provider first, coming back to where the person was going", async () => {
    window.history.replaceState(null, "", "/logs?range=1h");
    showSignIn();

    const button = await screen.findByRole("link", { name: "Sign in with Microsoft" });

    expect(button.getAttribute("href")).toBe(
      `/api/v1/session/provider/start?${new URLSearchParams({ returnUrl: "/logs?range=1h" }).toString()}`,
    );
    expect(screen.getByText("or with a Veyra account")).toBeInTheDocument();
  });

  it("says why the provider's sign-in was refused", async () => {
    window.history.replaceState(null, "", "/?sso=no-role");
    showSignIn();

    expect(await screen.findByRole("alert")).toHaveTextContent("no role in Veyra");
  });

  it("sends a person whose email is taken to an Admin, not to matching by email (VEY-246)", async () => {
    window.history.replaceState(null, "", "/?sso=email-taken");
    showSignIn();

    const alert = await screen.findByRole("alert");

    expect(alert).toHaveTextContent("Ask an Admin to remove it");
    expect(alert).toHaveTextContent("only when the provider has verified your email");
    expect(alert).not.toHaveTextContent("turn on Match accounts by email");
  });

  it("shows the password form only when single sign-on is off", async () => {
    vi.mocked(api.singleSignOnOffer).mockResolvedValue({ enabled: false, name: "Microsoft" });
    showSignIn();

    await screen.findByRole("button", { name: "Sign in" });
    expect(screen.queryByRole("link", { name: /Sign in with/ })).not.toBeInTheDocument();
  });
});

describe("the test of single sign-on on Settings (VEY-13)", () => {
  it("shows what a test came to after the round trip", async () => {
    window.history.replaceState(null, "", "/settings?section=Security&ssoTest=done");
    vi.mocked(api.singleSignOnTest).mockResolvedValue({
      issuer: "https://login.microsoftonline.com/t/v2.0",
      subject: "s1",
      email: "ana@example.com",
      name: "Ana K",
      roles: ["Veyra.Editor"],
      role: "Editor",
      existing: false,
      problem: null,
      enabled: false,
    });

    render(<SingleSignOnTest />);

    expect(await screen.findByText(/sign them in as Editor, a new account/)).toBeInTheDocument();
    expect(screen.getByText("Veyra.Editor")).toBeInTheDocument();
    expect(screen.getByText(/Switch on Sign in with the provider/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Test sign-in" })).toHaveAttribute("href", "/api/v1/session/provider/test");
  });
});
