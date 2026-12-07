import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import type { Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { FollowButton } from "./FollowButton";
import { forgetFollows, useFollows } from "./useFollows";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      follows: vi.fn(),
      follow: vi.fn(),
      unfollow: vi.fn(),
    },
  };
});

const person: Session = {
  id: "1",
  email: "dana@example.com",
  displayName: "Dana Kim",
  role: "Viewer",
  timeZone: "UTC",
  look: { chosen: "console", default: "forecast", mayChoose: true },
};

/** What the person follows, by title, as Account lists them. */
function Titles() {
  const { follows } = useFollows();

  return <output aria-label="Titles">{(follows ?? []).map((one) => one.title).join(", ")}</output>;
}

/** Buttons for the given thing ids, inside a router and a session, as a thing's header draws them. */
function renderButtons(...ids: string[]) {
  return render(
    <SignedIn session={person}>
      <MemoryRouter>
        {ids.map((id) => (
          <div key={id} data-testid={id}>
            <FollowButton id={id} />
          </div>
        ))}
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  forgetFollows();
  vi.mocked(api.follows).mockResolvedValue([{ kind: "host", environment: "", name: "web-01", title: "web-01" }]);
  vi.mocked(api.follow).mockResolvedValue(undefined);
  vi.mocked(api.unfollow).mockResolvedValue(undefined);
});

describe("FollowButton", () => {
  it("FollowButton_ManyOnOnePage_ReadsTheFollowsOnce", async () => {
    renderButtons("host::web-01", "service:production:Orders.API");

    const host = within(screen.getByTestId("host::web-01"));
    await waitFor(() =>
      expect(host.getByRole("button", { name: "Following" })).toHaveAttribute("aria-pressed", "true"),
    );
    expect(
      within(screen.getByTestId("service:production:Orders.API")).getByRole("button", { name: "Follow" }),
    ).toHaveAttribute("aria-pressed", "false");
    expect(api.follows).toHaveBeenCalledTimes(1);
  });

  it("FollowButton_Follow_PutsTheThingAndPointsToMyNotifications", async () => {
    const user = userEvent.setup();
    renderButtons("service:production:Orders.API");

    const button = await screen.findByRole("button", { name: "Follow" });
    expect(button).toHaveAttribute("title", expect.stringMatching(/email about it if My notifications is on/));
    await user.click(button);

    expect(api.follow).toHaveBeenCalledWith({ kind: "service", environment: "production", name: "Orders.API" });
    expect(screen.getByRole("button", { name: "Following" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("link", { name: "My notifications" })).toHaveAttribute("href", "/account#my-notifications");
  });

  it("FollowButton_Follow_ReadsTheListAgainForWhatTheServerCallsIt", async () => {
    const user = userEvent.setup();
    vi.mocked(api.follows)
      .mockResolvedValueOnce([{ kind: "host", environment: "", name: "web-01", title: "web-01" }])
      .mockResolvedValueOnce([
        { kind: "host", environment: "", name: "web-01", title: "web-01" },
        { kind: "check", environment: "production", name: "chk-7f3a", title: "Shop home page" },
      ]);
    render(
      <SignedIn session={person}>
        <MemoryRouter>
          <FollowButton id="check:production:chk-7f3a" />
          <Titles />
        </MemoryRouter>
      </SignedIn>,
    );

    await user.click(await screen.findByRole("button", { name: "Follow" }));

    // The server names what was followed, such as an uptime check by its name, so the list is read once more for it.
    const titles = screen.getByRole("status", { name: "Titles" });
    await waitFor(() => expect(titles).toHaveTextContent("web-01, Shop home page"));
    expect(api.follows).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: "Following" })).toHaveAttribute("aria-pressed", "true");
  });

  it("FollowButton_Following_DeletesTheFollow", async () => {
    const user = userEvent.setup();
    renderButtons("host::web-01");

    await user.click(await screen.findByRole("button", { name: "Following" }));

    expect(api.unfollow).toHaveBeenCalledWith({ kind: "host", environment: "", name: "web-01" });
    expect(screen.getByRole("button", { name: "Follow" })).toHaveAttribute("aria-pressed", "false");
  });

  it("FollowButton_Refused_GoesBackAndSaysWhy", async () => {
    const user = userEvent.setup();
    vi.mocked(api.follow).mockRejectedValue(new ApiError(404, "You cannot see this thing."));
    renderButtons("database::microsoft.sql_server sql-01");

    await user.click(await screen.findByRole("button", { name: "Follow" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("You cannot see this thing.");
    expect(screen.getByRole("button", { name: "Follow" })).toHaveAttribute("aria-pressed", "false");
    expect(api.follow).toHaveBeenCalledWith({
      kind: "database",
      environment: "",
      name: "microsoft.sql_server sql-01",
    });
  });

  it("FollowButton_Help_SaysEmailComesIfMyNotificationsIsOn", async () => {
    const user = userEvent.setup();
    renderButtons("check:production:shop-home");

    await user.click(screen.getByRole("button", { name: "What Follow means" }));

    expect(screen.getByRole("tooltip")).toHaveTextContent(/My notifications/);
  });

  it("FollowButton_AJob_OffersNoFollow", () => {
    renderButtons("job:production:nightly-billing", "lot");

    expect(screen.queryByRole("button", { name: /Follow/ })).not.toBeInTheDocument();
  });
});
