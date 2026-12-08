import { describe, expect, it } from "vitest";

import { readNotifications } from "./NotificationsScreen.assistant";
import { channels, emailServer, incidentBot, onCall, opsAlerts } from "./testChannels";

describe("the Notifications screen's reading", () => {
  it("names a failing channel and starts at the channels", () => {
    const reading = readNotifications({ emailServer, channels, personalChannels: 0 });

    expect(reading.verdict).toMatchObject({ headline: "One channel fails.", tone: "bad" });
    expect(reading.verdict.text).toContain(incidentBot.name);
    expect(reading.start).toBe("channels");
  });

  it("leaves out a failing channel that is switched off", () => {
    const off = { ...incidentBot, enabled: false };
    const reading = readNotifications({ emailServer, channels: [opsAlerts, off], personalChannels: 0 });

    expect(reading.verdict).toMatchObject({ headline: "Every channel sends.", tone: "ok" });
  });

  it("warns when email channels have no server to send through", () => {
    const reading = readNotifications({
      emailServer: { ...emailServer, configured: false },
      channels: [opsAlerts, onCall],
      personalChannels: 0,
    });

    expect(reading.verdict).toMatchObject({ headline: "No email server.", tone: "warn" });
    expect(reading.start).toBe("email");
  });

  it("warns when there is no channel at all", () => {
    const reading = readNotifications({ emailServer, channels: [], personalChannels: 0 });

    expect(reading.verdict).toMatchObject({ headline: "No channel yet.", tone: "warn" });
  });
});
