import type { AssistantEntry } from "../assistant/entry";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/adr/0011-two-factor-sign-in.md";

/**
 * The Assistant's entry for the signed-in person's own account (ADR 0071): who they are, how they sign in, their own
 * choices, and where and when they signed in.
 */
export const accountAssistant: AssistantEntry<null> = {
  route: "account",
  name: "Your account",
  purpose: "Your own account: how you sign in, how far in you reach, your own choices, and your own emails.",
  parts: [
    {
      id: "you",
      icon: "people",
      title: "You",
      says: "Your name, role, and teams, what your role allows, and when your account started and last signed in.",
    },
    {
      id: "password",
      icon: "key",
      title: "Password",
      says: "Change your password here; every other browser is signed out. With single sign-on, your provider keeps it.",
    },
    {
      id: "two-factor",
      icon: "key",
      title: "Two-factor sign-in",
      says: "Whether a code from your phone is asked at sign-in. Set it up, make new recovery codes, or switch it off.",
    },
    {
      id: "times",
      icon: "time",
      title: "Times",
      says: "The time zone every screen shows times in, on every device.",
    },
    {
      id: "look",
      icon: "settings",
      title: "Look",
      says: "How the whole app looks for you. A card picks a look; your choice follows you to every device.",
    },
    {
      id: "lists",
      icon: "list",
      title: "Lists",
      says: "Whether a list with one item you may see opens that item's page in its place.",
    },
    {
      id: "emails",
      icon: "alert",
      title: "My notifications",
      says: "Your own emails about incidents: what about, which levels, and your quiet hours.",
    },
    {
      id: "sessions",
      icon: "list",
      title: "Where you are signed in",
      says: "Each browser signed in as you now. Sign out one you do not know, or everywhere else.",
    },
    {
      id: "signins",
      icon: "table",
      title: "Recent sign-ins",
      says: "Every attempt to sign in as you, newest first, with how it ended and where it came from.",
      advanced: true,
    },
  ],
  more: {
    flow: [],
    terms: [
      { term: "Recovery code", meaning: "A one-time code that signs you in when your phone is not at hand." },
      { term: "Session", meaning: "One browser signed in as you, until it signs out or ends." },
    ],
    guide,
  },
};
