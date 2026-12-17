import type { AssistantEntry, PageReading } from "../assistant/entry";
import type { FrontEnd } from "../api/types";
import { frontEndState } from "./frontEndWords";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/integrations/browser-apps.md";

/**
 * How the front ends stand now: refused pages first, then the ones still waiting for their first page.
 *
 * @param list - The front ends the person sees.
 * @returns The line, and the list to start at when one needs care.
 */
export function readFrontEnds(list: FrontEnd[]): PageReading {
  if (list.length === 0) {
    return {
      verdict: { headline: "No front end yet.", text: "Admins add one with Add a front end.", tone: "none" },
    };
  }

  const refused = list.filter((frontEnd) => frontEndState(frontEnd) === "refused").length;
  const waiting = list.filter((frontEnd) => frontEndState(frontEnd) === "waiting").length;

  if (refused > 0) {
    return {
      verdict: {
        headline: refused === 1 ? "One front end had a page refused." : `${refused} front ends had pages refused.`,
        text: "A page came from a site the front end does not list. Allow the site in its settings, in Advanced.",
        tone: "bad",
      },
      start: "list",
    };
  }

  if (waiting > 0) {
    return {
      verdict: {
        headline: waiting === 1 ? "One front end is waiting." : `${waiting} front ends are waiting.`,
        text: "No page has arrived since Veyra started. Open the app; check its address and key if nothing comes.",
        tone: "warn",
      },
      start: "list",
    };
  }

  return {
    verdict: {
      headline: "Every front end is sending.",
      text: list.length === 1 ? "Its pages arrive." : `The pages of all ${list.length} arrive.`,
      tone: "ok",
    },
  };
}

/** The Assistant's entry for the Front ends page (ADR 0087): web apps in browsers, refused and waiting first. */
export const frontEndsAssistant: AssistantEntry<FrontEnd[]> = {
  route: "front-ends",
  name: "Front ends",
  purpose: "The web apps people use in their browsers, whether their pages arrive, and how to add one.",
  parts: [
    {
      id: "state",
      icon: "state",
      title: "What it is",
      says: "What a front end is. Admins add one here with Add a front end: name it, say where it runs, copy two values.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Front ends by state",
      says: "How many had a page refused, how many wait for their first page, and how many are receiving.",
    },
    {
      id: "list",
      icon: "table",
      title: "The front ends",
      says: "Each with where it runs, its state, and its last hour. A row opens its page: errors, slow clicks, Web Vitals.",
    },
    {
      id: "settings",
      icon: "table",
      title: "Settings of each front end",
      says: "Advanced, Admins only: its sites, this machine, limits, the share of clicks traced, a new key, and Remove.",
    },
  ],
  read: readFrontEnds,
  more: {
    flow: [
      "Add: a name and where it runs",
      "Connect: Veyra's address and the key in the app",
      "Open the app: the first page turns it green",
    ],
    terms: [
      { term: "Refused", meaning: "A page from a site the front end does not list sent with its key." },
      { term: "On my machine", meaning: "Any port of localhost, 127.0.0.1, and [::1], for development." },
    ],
    guide,
  },
};
