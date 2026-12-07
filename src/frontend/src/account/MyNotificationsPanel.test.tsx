import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import type { MyNotifications, Session } from "../api/types";
import { SignedIn } from "../test/signedIn";
import { forgetFollows } from "../things/useFollows";
import { MyNotificationsPanel } from "./MyNotificationsPanel";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      myNotifications: vi.fn(),
      setMyNotifications: vi.fn(),
      follows: vi.fn(),
      follow: vi.fn(),
      unfollow: vi.fn(),
    },
  };
});

const person: Session = {
  id: "lena",
  email: "lena.hoffmann@example.com",
  displayName: "Lena Hoffmann",
  role: "Editor",
  timeZone: "Europe/Berlin",
  look: { chosen: null, default: "console", mayChoose: true },
};

/** What a person who never set anything is answered: off, about what they follow, the night quiet (ADR 0065). */
const defaults: MyNotifications = {
  enabled: false,
  about: "Following",
  sendCritical: true,
  sendWarning: true,
  sendResolved: true,
  quietHours: { from: "22:00", until: "07:00", weekends: true },
};

function renderPanel(session: Session = person) {
  return render(
    <SignedIn session={session}>
      <MemoryRouter>
        <MyNotificationsPanel email="lena.hoffmann@example.com" />
      </MemoryRouter>
    </SignedIn>,
  );
}

beforeEach(() => {
  forgetFollows();
  vi.mocked(api.myNotifications).mockResolvedValue(defaults);
  vi.mocked(api.setMyNotifications).mockResolvedValue(undefined);
  vi.mocked(api.follows).mockResolvedValue([
    { kind: "service", environment: "production", name: "payments-gateway", title: "payments-gateway" },
    // The server titles anything but a check by its name; a database server is still said with its engine's name.
    {
      kind: "database",
      environment: "",
      name: "microsoft.sql_server sql-01",
      title: "microsoft.sql_server sql-01",
    },
    { kind: "check", environment: "production", name: "chk-7f3a", title: "Shop home page" },
  ]);
  vi.mocked(api.unfollow).mockResolvedValue(undefined);
});

describe("MyNotificationsPanel", () => {
  it("MyNotificationsPanel_Read_ShowsEveryChoiceAsKept", async () => {
    renderPanel();

    const panel = await screen.findByRole("region", { name: "My notifications" });
    const email = await within(panel).findByRole("switch", { name: "Email me at lena.hoffmann@example.com" });
    expect(email).toHaveAttribute("aria-checked", "false");
    const about = within(panel).getByRole("radiogroup", { name: "About" });
    expect(within(about).getByRole("radio", { name: "What I follow" })).toBeChecked();
    expect(within(about).getByRole("radio", { name: "Everything my teams see" })).not.toBeChecked();
    expect(within(panel).getByRole("checkbox", { name: "Critical" })).toBeChecked();
    expect(within(panel).getByRole("checkbox", { name: "Warning" })).toBeChecked();
    expect(within(panel).getByRole("checkbox", { name: "Resolutions" })).toBeChecked();
    expect(within(panel).getByRole("checkbox", { name: "Quiet hours" })).toBeChecked();
    expect(within(panel).getByLabelText("From")).toHaveValue("22:00");
    expect(within(panel).getByLabelText("Until")).toHaveValue("07:00");
    expect(within(panel).getByRole("checkbox", { name: "Weekends too" })).toBeChecked();
    expect(within(panel).getByText(/in your time zone Europe\/Berlin/)).toBeVisible();
  });

  it("MyNotificationsPanel_EveryPart_ExplainsItself", async () => {
    renderPanel();

    const panel = await screen.findByRole("region", { name: "My notifications" });
    await within(panel).findByRole("switch");
    for (const part of ["My notifications", "Email me", "About", "Levels", "Quiet hours", "What you follow"]) {
      expect(within(panel).getByRole("button", { name: `What ${part} means` })).toBeInTheDocument();
    }
  });

  it("MyNotificationsPanel_Save_PutsEveryChoice", async () => {
    const user = userEvent.setup();
    renderPanel();

    const panel = await screen.findByRole("region", { name: "My notifications" });
    await user.click(await within(panel).findByRole("switch", { name: /^Email me at/ }));
    await user.click(within(panel).getByRole("radio", { name: "Everything my teams see" }));
    await user.click(within(panel).getByRole("checkbox", { name: "Warning" }));
    await user.click(within(panel).getByRole("checkbox", { name: "Weekends too" }));
    await user.click(within(panel).getByRole("button", { name: "Save notifications" }));

    expect(api.setMyNotifications).toHaveBeenCalledWith({
      enabled: true,
      about: "Everything",
      sendCritical: true,
      sendWarning: false,
      sendResolved: true,
      quietHours: { from: "22:00", until: "07:00", weekends: false },
    });
    expect(await within(panel).findByRole("status")).toHaveTextContent("Saved.");
  });

  it("MyNotificationsPanel_NoQuietHours_SavesNone", async () => {
    const user = userEvent.setup();
    renderPanel();

    const panel = await screen.findByRole("region", { name: "My notifications" });
    await user.click(await within(panel).findByRole("checkbox", { name: "Quiet hours" }));
    expect(within(panel).queryByLabelText("From")).toBeNull();
    await user.click(within(panel).getByRole("button", { name: "Save notifications" }));

    expect(api.setMyNotifications).toHaveBeenCalledWith(expect.objectContaining({ quietHours: null }));
  });

  it("MyNotificationsPanel_Refused_SaysWhy", async () => {
    const user = userEvent.setup();
    vi.mocked(api.setMyNotifications).mockRejectedValue(new ApiError(400, "Pick at least one level."));
    renderPanel();

    const panel = await screen.findByRole("region", { name: "My notifications" });
    await user.click(await within(panel).findByRole("button", { name: "Save notifications" }));

    expect(await within(panel).findByRole("alert")).toHaveTextContent("Pick at least one level.");
  });

  it("MyNotificationsPanel_Follows_LeadToEachThingAndUnfollow", async () => {
    const user = userEvent.setup();
    renderPanel();

    const list = await screen.findByRole("list", { name: "What you follow" });
    const service = within(list).getByRole("link", { name: /payments-gateway/ });
    expect(service).toHaveAttribute("href", "/services/payments-gateway?environment=production");
    expect(within(list).getByRole("link", { name: /SQL Server sql-01/ })).toHaveAttribute(
      "href",
      "/databases/microsoft.sql_server/sql-01",
    );

    // Each is listed by what people call it: an uptime check by its name, not the id in its address.
    const check = within(list).getByRole("link", { name: /Shop home page/ });
    expect(check).toHaveAttribute("href", "/checks/chk-7f3a");
    expect(within(list).queryByText("chk-7f3a")).not.toBeInTheDocument();
    expect(within(list).getByRole("button", { name: "Unfollow Shop home page" })).toBeVisible();

    await user.click(within(list).getByRole("button", { name: "Unfollow payments-gateway" }));

    expect(api.unfollow).toHaveBeenCalledWith({
      kind: "service",
      environment: "production",
      name: "payments-gateway",
    });
    await waitFor(() => expect(within(list).queryByRole("link", { name: /payments-gateway/ })).toBeNull());
  });

  it("MyNotificationsPanel_FollowingNothing_SaysHowToFollow", async () => {
    vi.mocked(api.follows).mockResolvedValue([]);
    renderPanel();

    const panel = await screen.findByRole("region", { name: "My notifications" });
    expect(await within(panel).findByText(/You follow nothing yet, so no email comes\./)).toBeVisible();
    expect(within(panel).getByText(/press Follow in its row/)).toBeVisible();
  });

  it("MyNotificationsPanel_NoZoneOnTheAccount_SaysQuietHoursAreInUtc", async () => {
    renderPanel({ ...person, timeZone: null });

    const panel = await screen.findByRole("region", { name: "My notifications" });
    expect(await within(panel).findByText(/in UTC, until you pick your time zone under Times/)).toBeVisible();
  });
});
