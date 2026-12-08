import type { AssistantEntry, PageReading } from "../assistant/entry";
import type { ChannelList } from "../api/types";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/architecture/alerting.md";

/**
 * How the channels stand now: a channel switched on whose last message failed needs a person, and so do email
 * channels with no email server to send through; with no channel at all, nobody is told of an alert.
 *
 * @param list - The channels and the email server, as the screen holds them.
 * @returns The line, and the part to start at when something fails.
 */
export function readNotifications(list: ChannelList): PageReading {
  const failing = list.channels.filter((channel) => channel.enabled && channel.activity.lastError !== null);
  const emails = list.channels.filter((channel) => channel.enabled && channel.kind === "Email");

  if (failing.length > 0) {
    return {
      verdict: {
        headline: failing.length === 1 ? "One channel fails." : `${failing.length} channels fail.`,
        text: `${failing.map((channel) => channel.name).join(", ")}: the last message did not arrive. Its card says why.`,
        tone: "bad",
      },
      start: "channels",
    };
  }

  if (emails.length > 0 && !list.emailServer.configured) {
    return {
      verdict: {
        headline: "No email server.",
        text: "Email channels cannot send until a server and a sender are set in Settings.",
        tone: "warn",
      },
      start: "email",
    };
  }

  if (list.channels.length === 0) {
    return {
      verdict: {
        headline: "No channel yet.",
        text: "Alerts show only in Veyra until a webhook or an email channel is added.",
        tone: "warn",
      },
    };
  }

  return {
    verdict: { headline: "Every channel sends.", text: "No channel's last message failed.", tone: "ok" },
  };
}

/**
 * The Assistant's entry for Notifications (ADR 0071): where Veyra tells people about alerts, the email server those
 * messages go through, and one card per channel.
 */
export const notificationsAssistant: AssistantEntry<ChannelList> = {
  route: "notifications",
  name: "Notifications",
  purpose: "Where Veyra tells people about alerts: the webhook and email channels, which Admins add and change.",
  parts: [
    {
      id: "head",
      icon: "action",
      title: "Notifications",
      says: "What a channel is told of. Admins add a webhook or an email channel with Add channel.",
    },
    {
      id: "email",
      icon: "settings",
      title: "Email server",
      says: "The SMTP server email channels send through. Change in Settings opens its section.",
    },
    {
      id: "personal",
      icon: "people",
      title: "Personal emails",
      says: "How many people get their own emails, which each sets on their account.",
    },
    {
      id: "channels",
      icon: "list",
      title: "Channels",
      says: "A card per channel with what it sends and 14 days of messages, sent and failed. A day lists its alerts; Edit opens the channel beside the page.",
    },
  ],
  read: readNotifications,
  more: {
    flow: [
      "An alert opens, gets worse, or clears",
      "Delivery outbox, tried again for about 25 minutes",
      "Webhook or email",
    ],
    terms: [
      { term: "Channel", meaning: "A webhook or an email list that is told of alerts of the levels it chooses." },
      { term: "Advice", meaning: "Never sent. Only critical alerts, warnings, and resolutions are." },
    ],
    guide,
  },
};
