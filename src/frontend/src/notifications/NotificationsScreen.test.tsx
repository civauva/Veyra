import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as client from "../api/client";
import { api, ApiError } from "../api/client";
import { App } from "../app/App";
import { SessionProvider } from "../session/SessionProvider";
import { previewSession, sessionWith, settingsViewerAccess } from "../users/testAccess";
import { teams } from "../users/testAccess";
import { channels, emailServer, onCall, opsAlerts, weekendTeam } from "./testChannels";
import { clearSnapshot } from "../home/testSnapshots";
import { expectNoDeadMarks } from "../ui/instruments";

vi.mock("../api/client", async (importOriginal) => {
  const original = await importOriginal<typeof client>();

  return {
    ...original,
    api: {
      setupStatus: vi.fn(),
      currentSession: vi.fn(),
      signOut: vi.fn(),
      home: vi.fn(),
      listChannels: vi.fn(),
      createChannel: vi.fn(),
      updateChannel: vi.fn(),
      deleteChannel: vi.fn(),
      testChannel: vi.fn(),
      testDraft: vi.fn(),
      listTeams: vi.fn(),
    },
  };
});

const admin = {
  id: "1",
  email: "ana@example.com",
  displayName: "Ana Admin",
  role: "Admin" as const,
  timeZone: null,
  look: { chosen: null, default: "forecast", mayChoose: true },
};

function renderScreen() {
  return render(
    <MemoryRouter initialEntries={["/notifications"]}>
      <SessionProvider>
        <App />
      </SessionProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  // The shell settles its environment from the home snapshot before a screen reads (VEY-171), as a server answers it.
  vi.mocked(api.home).mockResolvedValue(clearSnapshot);
  vi.mocked(api.currentSession).mockResolvedValue(admin);
  vi.mocked(api.listChannels).mockResolvedValue({ emailServer, channels, personalChannels: 3 });
  vi.mocked(api.listTeams).mockResolvedValue(teams);
});

describe("NotificationsScreen", () => {
  it("shows the email server and one card per channel, the failing one with its reason", async () => {
    renderScreen();

    expect(await screen.findByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
    expect(await screen.findByText("smtp.example.com:587")).toBeVisible();
    expect(screen.getByRole("link", { name: "Change in Settings" })).toHaveAttribute("href", "/settings?section=Email");

    const bot = screen.getByRole("article", { name: "Incident bot" });
    expect(bot).toHaveClass("failing");
    expect(within(bot).getByText(/Last try failed at 07:04\./)).toBeVisible();
    expect(within(bot).getByText(/Timed out after 10 s\. Veyra tries again at 07:12\./)).toBeVisible();
    expect(within(bot).getByText("14 days · 2 sent, 3 failed")).toBeVisible();

    const ops = screen.getByRole("article", { name: "#ops-alerts" });
    expect(within(ops).getByText("Webhook · https://hooks.slack.com/services/T0…")).toBeVisible();
    expect(within(ops).getByText("Last 07:01 · 204")).toBeVisible();
    expect(within(ops).getByRole("switch", { name: "#ops-alerts switched on" })).toBeChecked();

    expect(within(screen.getByRole("article", { name: "Weekend team" })).getByText(/Switched off/)).toBeVisible();
  });

  it("draws each channel's 14 days on a chart whose days list that day's alerts", async () => {
    const { container } = renderScreen();

    const bot = await screen.findByRole("article", { name: "Incident bot" });
    expect(within(bot).getByRole("application", { name: /^14 days · 2 sent, 3 failed, per day/ })).toBeVisible();
    const days = within(bot).getAllByRole("link", { name: /Click to list the alerts of that day$/ });
    expect(days).toHaveLength(14);
    expect(days[13]).toHaveAttribute("href", "/alerts?day=2026-11-10");
    expect(days[13]).toHaveAccessibleName(/: 0 sent, 3 failed. Click/);
    expectNoDeadMarks(container);
  });

  it("explains the channel cards with one question mark", async () => {
    const user = userEvent.setup();
    renderScreen();

    await screen.findByRole("article", { name: "Incident bot" });
    expect(screen.getAllByRole("button", { name: "What Channels means" })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "What Channels means" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/14 days/);
  });

  it("adds a webhook from the side panel", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createChannel).mockResolvedValue(opsAlerts);
    renderScreen();

    await user.click(await screen.findByRole("button", { name: "+ Add channel" }));
    const panel = screen.getByRole("dialog", { name: "Add a channel" });
    expect(within(panel).getByLabelText("Name")).toHaveFocus();
    await user.type(within(panel).getByLabelText("Name"), "#ops-alerts");
    await user.type(within(panel).getByLabelText("URL"), "https://hooks.slack.com/services/T0A1/B0C2/x9Y");
    await user.click(within(panel).getByLabelText("Warning"));
    await user.click(within(panel).getByRole("button", { name: "Save channel" }));

    expect(api.createChannel).toHaveBeenCalledWith({
      name: "#ops-alerts",
      kind: "Webhook",
      enabled: true,
      sendCritical: true,
      sendWarning: false,
      sendResolved: true,
      webhookUrl: "https://hooks.slack.com/services/T0A1/B0C2/x9Y",
      emailRecipients: null,
      sendDigest: false,
      send: "Incident",
      waitCriticalMinutes: 2,
      waitWarningMinutes: 5,
      remindHours: 4,
      audience: { team: null },
      areas: [],
      quietHours: null,
    });
    expect(within(panel).queryByLabelText("Weekly digest")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.listChannels).toHaveBeenCalledTimes(2);
  });

  it("adds an email channel with one address per line", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createChannel).mockResolvedValue(onCall);
    renderScreen();

    await user.click(await screen.findByRole("button", { name: "+ Add channel" }));
    const panel = screen.getByRole("dialog");
    await user.click(within(panel).getByLabelText("Email"));
    await user.type(within(panel).getByLabelText("Name"), "On-call");
    await user.type(within(panel).getByLabelText("Recipients"), "oncall@example.com{enter}lead@example.com");
    expect(within(panel).getByLabelText("Weekly digest")).not.toBeChecked();
    await user.click(within(panel).getByLabelText("Weekly digest"));
    await user.click(within(panel).getByRole("button", { name: "Save channel" }));

    expect(api.createChannel).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "Email",
        webhookUrl: null,
        emailRecipients: ["oncall@example.com", "lead@example.com"],
        sendDigest: true,
      }),
    );
  });

  it("offers how a new channel is told, per incident with its waits and reminders by default (ADR 0064)", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createChannel).mockResolvedValue(onCall);
    renderScreen();

    await user.click(await screen.findByRole("button", { name: "+ Add channel" }));
    const panel = screen.getByRole("dialog");
    const send = within(panel).getByRole("radiogroup", { name: "Send" });
    expect(within(send).getByRole("radio", { name: /^One message per incident/ })).toBeChecked();
    expect(within(send).getByRole("radio", { name: /^Every alert/ })).not.toBeChecked();
    expect(within(panel).getByRole("button", { name: "What Send means" })).toBeVisible();

    const critical = within(panel).getByRole("radiogroup", { name: "Wait before sending a Critical" });
    const warning = within(panel).getByRole("radiogroup", { name: "Wait before sending a Warning" });
    const remind = within(panel).getByRole("radiogroup", { name: "Remind while nobody acknowledged it" });
    expect(
      within(critical)
        .getAllByRole("radio")
        .map((radio) => radio.closest("label")?.textContent),
    ).toEqual(["Now", "2 min", "5 min", "15 min"]);
    expect(within(critical).getByRole("radio", { name: "2 min" })).toBeChecked();
    expect(within(warning).getByRole("radio", { name: "5 min" })).toBeChecked();
    expect(within(remind).getByRole("radio", { name: "4 h" })).toBeChecked();

    await user.click(within(panel).getByRole("button", { name: "What Wait before sending a Critical means" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/shorter than the wait sends nothing/);
    await user.click(within(panel).getByRole("button", { name: "What Remind while nobody acknowledged it means" }));
    expect(screen.getByRole("tooltip")).toHaveTextContent(/Critical incidents only/);

    await user.click(within(critical).getByRole("radio", { name: "Now" }));
    await user.click(within(warning).getByRole("radio", { name: "15 min" }));
    await user.click(within(remind).getByRole("radio", { name: "Never" }));
    await user.type(within(panel).getByLabelText("Name"), "Pager");
    await user.type(within(panel).getByLabelText("URL"), "https://hooks.example.com/x");
    await user.click(within(panel).getByRole("button", { name: "Save channel" }));

    expect(api.createChannel).toHaveBeenCalledWith(
      expect.objectContaining({ send: "Incident", waitCriticalMinutes: 0, waitWarningMinutes: 15, remindHours: 0 }),
    );
  });

  it("hides reminders for a channel told of every alert, and sends it none", async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateChannel).mockResolvedValue(onCall);
    renderScreen();

    const email = await screen.findByRole("article", { name: "On-call" });
    await user.click(within(email).getByRole("button", { name: "Edit" }));
    const panel = screen.getByRole("dialog", { name: "Change On-call" });
    expect(within(panel).getByRole("radiogroup", { name: "Remind while nobody acknowledged it" })).toBeVisible();

    await user.click(within(panel).getByRole("radio", { name: /^Every alert/ }));
    expect(within(panel).queryByRole("radiogroup", { name: "Remind while nobody acknowledged it" })).toBeNull();
    expect(within(panel).getByText(/as alert documents for receivers that parse them/)).toBeVisible();
    await user.click(within(panel).getByRole("button", { name: "Save changes" }));

    expect(api.updateChannel).toHaveBeenCalledWith(
      "c2",
      expect.objectContaining({ send: "Alert", waitCriticalMinutes: 2, waitWarningMinutes: 5, remindHours: 0 }),
    );
  });

  it("keeps the wait of a level only while the channel takes that level", async () => {
    const user = userEvent.setup();
    renderScreen();

    await user.click(await screen.findByRole("button", { name: "+ Add channel" }));
    const panel = screen.getByRole("dialog");
    await user.click(within(panel).getByLabelText("Warning"));

    expect(within(panel).queryByRole("radiogroup", { name: "Wait before sending a Warning" })).toBeNull();
    expect(within(panel).getByRole("radiogroup", { name: "Wait before sending a Critical" })).toBeVisible();
  });

  it("shows how each channel is told in one line, and its skipped messages apart from failures", async () => {
    renderScreen();

    const email = await screen.findByRole("article", { name: "On-call" });
    expect(within(email).getByText("Per incident · Critical after 2 min · reminds every 4 h")).toBeVisible();
    expect(within(email).getByText("14 days · 6 sent, 0 failed, 3 skipped")).toBeVisible();
    expect(within(email).getByRole("application", { name: /, per day/ })).toBeVisible();
    const days = within(email).getAllByRole("link", { name: /Click to list the alerts of that day$/ });
    expect(days[2]).toHaveAccessibleName(/: 0 sent, 0 failed, 1 skipped. Click/);

    const ops = screen.getByRole("article", { name: "#ops-alerts" });
    expect(within(ops).getByText("Every alert · Critical at once · Warning at once")).toBeVisible();
  });

  describe("who hears a channel (ADR 0065)", () => {
    it("is for everyone and every area, without quiet hours, when added", async () => {
      const user = userEvent.setup();
      renderScreen();

      await user.click(await screen.findByRole("button", { name: "+ Add channel" }));
      const panel = screen.getByRole("dialog");
      const audience = within(panel).getByRole("combobox", { name: "For" });
      expect(audience).toHaveValue("");
      expect(
        within(audience)
          .getAllByRole("option")
          .map((option) => option.textContent),
      ).toEqual(["Everyone", "Everyone (today's access)", "DBA", "Payments", "Support"]);

      const areas = within(panel).getByRole("group", { name: "Areas" });
      expect(
        within(areas)
          .getAllByRole("checkbox")
          .map((box) => box.closest("label")?.textContent),
      ).toEqual(["Services", "Databases", "Hosts", "Containers", "Uptime", "Jobs", "Veyra"]);
      expect(
        within(areas)
          .getAllByRole("checkbox")
          .filter((box) => (box as HTMLInputElement).checked),
      ).toEqual([]);
      expect(within(panel).getByText("None ticked means every area.")).toBeVisible();

      expect(within(panel).getByRole("checkbox", { name: "Quiet hours" })).not.toBeChecked();
      expect(within(panel).queryByLabelText("From")).toBeNull();
    });

    it("sends a team's channel with its areas and quiet hours, in the browser's zone by default", async () => {
      const user = userEvent.setup();
      vi.mocked(api.createChannel).mockResolvedValue(weekendTeam);
      renderScreen();

      await user.click(await screen.findByRole("button", { name: "+ Add channel" }));
      const panel = screen.getByRole("dialog");
      await user.type(within(panel).getByLabelText("Name"), "DBA night");
      await user.type(within(panel).getByLabelText("URL"), "https://hooks.example.com/dba");
      await user.selectOptions(within(panel).getByRole("combobox", { name: "For" }), "DBA");
      await user.click(within(panel).getByRole("checkbox", { name: "Databases" }));
      await user.click(within(panel).getByRole("checkbox", { name: "Jobs" }));
      expect(within(panel).getByText("Only these areas.")).toBeVisible();

      await user.click(within(panel).getByRole("checkbox", { name: "Quiet hours" }));
      expect(within(panel).getByLabelText("From")).toHaveValue("22:00");
      expect(within(panel).getByLabelText("Until")).toHaveValue("07:00");
      expect(within(panel).getByLabelText("Time zone")).toHaveValue("UTC");
      expect(within(panel).getByRole("checkbox", { name: "Weekends too" })).toBeChecked();

      await user.click(within(panel).getByRole("button", { name: "What Quiet hours means" }));
      expect(screen.getByRole("tooltip")).toHaveTextContent(/Warnings wait until quiet hours end/);
      expect(screen.getByRole("tooltip")).toHaveTextContent(/Criticals always come at once/);
      await user.keyboard("{Escape}");

      await user.clear(within(panel).getByLabelText("Time zone"));
      await user.type(within(panel).getByLabelText("Time zone"), "Europe/Berlin");
      await user.click(within(panel).getByRole("checkbox", { name: "Weekends too" }));
      await user.click(within(panel).getByRole("button", { name: "Save channel" }));

      expect(api.createChannel).toHaveBeenCalledWith(
        expect.objectContaining({
          audience: { team: "team-dba" },
          areas: ["Databases", "Jobs"],
          quietHours: { from: "22:00", until: "07:00", timeZone: "Europe/Berlin", weekends: false },
        }),
      );
    });

    it("refuses a time zone that is not one, and saves nothing", async () => {
      const user = userEvent.setup();
      renderScreen();

      await user.click(await screen.findByRole("button", { name: "+ Add channel" }));
      const panel = screen.getByRole("dialog");
      await user.type(within(panel).getByLabelText("Name"), "Night");
      await user.type(within(panel).getByLabelText("URL"), "https://hooks.example.com/n");
      await user.click(within(panel).getByRole("checkbox", { name: "Quiet hours" }));
      await user.clear(within(panel).getByLabelText("Time zone"));
      await user.type(within(panel).getByLabelText("Time zone"), "Mars/Olympus");
      await user.click(within(panel).getByRole("button", { name: "Save channel" }));

      expect(await within(panel).findByRole("alert")).toHaveTextContent("Pick a time zone from the list");
      expect(api.createChannel).not.toHaveBeenCalled();
    });

    it("opens a team's channel with its team, areas, and quiet hours", async () => {
      const user = userEvent.setup();
      renderScreen();

      const card = await screen.findByRole("article", { name: "Weekend team" });
      await user.click(within(card).getByRole("button", { name: "Edit" }));
      const panel = screen.getByRole("dialog", { name: "Change Weekend team" });

      expect(await within(panel).findByRole("option", { name: "DBA" })).toBeInTheDocument();
      expect(within(panel).getByRole("combobox", { name: "For" })).toHaveValue("team-dba");
      expect(within(panel).getByRole("checkbox", { name: "Databases" })).toBeChecked();
      expect(within(panel).getByRole("checkbox", { name: "Services" })).not.toBeChecked();
      expect(within(panel).getByLabelText("Time zone")).toHaveValue("Europe/Berlin");
    });

    it("says on the card who a channel is for, its areas, and its quiet hours", async () => {
      renderScreen();

      const card = await screen.findByRole("article", { name: "Weekend team" });
      expect(
        within(card).getByText("For DBA · Databases, Jobs · quiet 22:00–07:00 Europe/Berlin and weekends"),
      ).toBeVisible();
      expect(
        within(screen.getByRole("article", { name: "#ops-alerts" })).getByText("For everyone · every area"),
      ).toBeVisible();
    });

    it("warns that a channel whose team was deleted hears nothing until a team is picked", async () => {
      const user = userEvent.setup();
      vi.mocked(api.listChannels).mockResolvedValue({
        emailServer,
        channels: [{ ...weekendTeam, audience: { team: "team-gone" }, teamName: null }],
        personalChannels: 0,
      });
      renderScreen();

      const card = await screen.findByRole("article", { name: "Weekend team" });
      expect(within(card).getByText(/Its team was deleted, so it hears nothing until a team is picked./)).toBeVisible();

      await user.click(within(card).getByRole("button", { name: "Edit" }));
      const panel = screen.getByRole("dialog");
      await within(panel).findByRole("option", { name: "DBA" });
      expect(within(panel).getByRole("combobox", { name: "For" })).toHaveValue("team-gone");
      expect(within(panel).getByRole("option", { name: "A deleted team: pick another" })).toBeDisabled();
    });

    it("counts the people who get their own emails, and explains where they ask for them", async () => {
      const user = userEvent.setup();
      renderScreen();

      expect(await screen.findByText("3 people get their own emails")).toBeVisible();
      await user.click(screen.getByRole("button", { name: "What Personal emails means" }));
      expect(screen.getByRole("tooltip")).toHaveTextContent(/Account → My notifications/);
    });
  });

  it("marks the email channels that receive the weekly digest", async () => {
    renderScreen();

    const email = await screen.findByRole("article", { name: "On-call" });
    expect(within(email).getByText("Weekly digest")).toHaveClass("pill", "on", "digest");
    expect(within(screen.getByRole("article", { name: "#ops-alerts" })).queryByText("Weekly digest")).toBeNull();
  });

  it("keeps the stored webhook URL when editing without typing a new one", async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateChannel).mockResolvedValue(opsAlerts);
    renderScreen();

    const ops = await screen.findByRole("article", { name: "#ops-alerts" });
    await user.click(within(ops).getByRole("button", { name: "Edit" }));
    const panel = screen.getByRole("dialog", { name: "Change #ops-alerts" });
    expect(within(panel).getByLabelText("URL")).toHaveAttribute("placeholder", "https://hooks.slack.com/services/T0…");
    await user.clear(within(panel).getByLabelText("Name"));
    await user.type(within(panel).getByLabelText("Name"), "#ops");
    await user.click(within(panel).getByRole("button", { name: "Save changes" }));

    expect(api.updateChannel).toHaveBeenCalledWith("c1", expect.objectContaining({ name: "#ops", webhookUrl: null }));
  });

  it("shows why saving failed and keeps the panel open", async () => {
    const user = userEvent.setup();
    vi.mocked(api.createChannel).mockRejectedValue(new ApiError(409, "Another channel already has this name."));
    renderScreen();

    await user.click(await screen.findByRole("button", { name: "+ Add channel" }));
    const panel = screen.getByRole("dialog");
    await user.type(within(panel).getByLabelText("Name"), "#ops-alerts");
    await user.type(within(panel).getByLabelText("URL"), "https://hooks.example.com/x");
    await user.click(within(panel).getByRole("button", { name: "Save channel" }));

    expect(await within(panel).findByRole("alert")).toHaveTextContent("Another channel already has this name.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("sends a test before saving and tells how it went", async () => {
    const user = userEvent.setup();
    vi.mocked(api.testDraft).mockResolvedValue({ succeeded: false, status: 404, error: "HTTP 404 Not Found" });
    renderScreen();

    await user.click(await screen.findByRole("button", { name: "+ Add channel" }));
    const panel = screen.getByRole("dialog");
    await user.type(within(panel).getByLabelText("Name"), "hook");
    await user.type(within(panel).getByLabelText("URL"), "https://hooks.example.com/x");
    await user.click(within(panel).getByRole("button", { name: "Send test" }));

    expect(await within(panel).findByRole("status")).toHaveTextContent("Test failed: HTTP 404 Not Found.");
    expect(api.testDraft).toHaveBeenCalledWith(expect.objectContaining({ name: "hook" }), null);
  });

  it("closes only an open explanation with Escape, keeping the side panel", async () => {
    const user = userEvent.setup();
    renderScreen();

    await user.click(await screen.findByRole("button", { name: "+ Add channel" }));
    await user.click(screen.getByRole("button", { name: "What Send means" }));
    expect(screen.getByRole("tooltip")).toBeVisible();
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("closes the side panel with Escape", async () => {
    const user = userEvent.setup();
    renderScreen();

    await user.click(await screen.findByRole("button", { name: "+ Add channel" }));
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("switches a channel off without touching its URL", async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateChannel).mockResolvedValue(opsAlerts);
    renderScreen();

    await user.click(await screen.findByRole("switch", { name: "#ops-alerts switched on" }));

    expect(api.updateChannel).toHaveBeenCalledWith(
      "c1",
      expect.objectContaining({ enabled: false, webhookUrl: null, name: "#ops-alerts" }),
    );
  });

  it("keeps an email channel's weekly digest when switching it off", async () => {
    const user = userEvent.setup();
    vi.mocked(api.updateChannel).mockResolvedValue(onCall);
    renderScreen();

    await user.click(await screen.findByRole("switch", { name: "On-call switched on" }));

    expect(api.updateChannel).toHaveBeenCalledWith("c2", expect.objectContaining({ enabled: false, sendDigest: true }));
  });

  it("sends a test from a card", async () => {
    const user = userEvent.setup();
    vi.mocked(api.testChannel).mockResolvedValue({ succeeded: true, status: 204, error: null });
    renderScreen();

    const ops = await screen.findByRole("article", { name: "#ops-alerts" });
    await user.click(within(ops).getByRole("button", { name: "Send test" }));

    expect(await within(ops).findByRole("status")).toHaveTextContent("Test delivered (204).");
  });

  it("deletes a channel only after confirming", async () => {
    const user = userEvent.setup();
    vi.mocked(api.deleteChannel).mockResolvedValue(undefined);
    renderScreen();

    const bot = await screen.findByRole("article", { name: "Incident bot" });
    await user.click(within(bot).getByRole("button", { name: "Delete" }));
    expect(api.deleteChannel).not.toHaveBeenCalled();
    await user.click(within(bot).getByRole("button", { name: "Yes, delete" }));

    expect(api.deleteChannel).toHaveBeenCalledWith("c3");
  });

  it("warns when email channels have no server to send through", async () => {
    vi.mocked(api.listChannels).mockResolvedValue({
      emailServer: { configured: false, host: null, port: 587, security: "Auto", from: null },
      channels,
      personalChannels: 0,
    });
    renderScreen();

    expect(await screen.findByText("No email server")).toBeVisible();
    const onCall = screen.getByRole("article", { name: "On-call" });
    expect(within(onCall).getByText(/this channel cannot send/)).toBeVisible();
  });

  it("is not offered to viewers", async () => {
    vi.mocked(api.currentSession).mockResolvedValue({ ...admin, role: "Viewer" });
    vi.mocked(api.home).mockRejectedValue(new ApiError(500, "not needed"));
    renderScreen();

    expect(await screen.findByRole("navigation", { name: "Main" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Notifications" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Notifications" })).not.toBeInTheDocument();
  });

  describe("for a person who may only read Settings (ADR 0047)", () => {
    it("shows the channels as they stand, with nothing to add, switch, test, edit, or delete", async () => {
      vi.mocked(api.currentSession).mockResolvedValue({
        ...sessionWith("Editor", settingsViewerAccess),
        look: admin.look,
      });
      renderScreen();

      const ops = await screen.findByRole("article", { name: "#ops-alerts" });
      expect(screen.getByRole("note")).toHaveTextContent("Only Admins change these settings.");
      expect(within(ops).getByRole("switch", { name: "#ops-alerts switched on" })).toBeChecked();
      expect(within(ops).getByRole("switch", { name: "#ops-alerts switched on" })).toBeDisabled();
      expect(screen.queryByRole("button", { name: "+ Add channel" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Send test" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
    });

    it("says that a preview changes nothing", async () => {
      vi.mocked(api.currentSession).mockResolvedValue({ ...previewSession(), look: admin.look });
      renderScreen();

      expect(await screen.findByRole("article", { name: "#ops-alerts" })).toBeVisible();
      expect(screen.getByRole("note")).toHaveTextContent("Read-only preview — nothing can be changed.");
      expect(screen.queryByRole("button", { name: "+ Add channel" })).not.toBeInTheDocument();
    });

    it("keeps every control for an Admin", async () => {
      renderScreen();

      const ops = await screen.findByRole("article", { name: "#ops-alerts" });
      expect(within(ops).getByRole("switch", { name: "#ops-alerts switched on" })).toBeEnabled();
      expect(within(ops).getByRole("button", { name: "Send test" })).toBeEnabled();
      expect(screen.getByRole("button", { name: "+ Add channel" })).toBeVisible();
      expect(screen.queryByRole("note")).not.toBeInTheDocument();
    });
  });
});
