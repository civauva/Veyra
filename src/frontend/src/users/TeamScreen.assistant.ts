import type { AssistantEntry } from "../assistant/entry";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/guides/teams-and-access.md";

/**
 * The Assistant's entry for one team (ADR 0071): its members, the areas it opens, its scope and sensitive data, and
 * what its members see, with changes held until saved.
 */
export const teamAssistant: AssistantEntry<null> = {
  route: "team",
  name: "Team",
  purpose: "One team: who is in it, which areas it opens, and what its members see. Admins change it.",
  parts: [
    {
      id: "head",
      icon: "people",
      title: "The team",
      says: "Its name and what it is for, which Admins edit in place. Delete team removes a team that is not built in.",
    },
    {
      id: "members",
      icon: "people",
      title: "Members",
      says: "Who is in the team. Admins add or remove people; Advanced shows a single sign-on group members follow.",
    },
    {
      id: "areas",
      icon: "settings",
      title: "Areas",
      says: "None, View, or Edit for each area of Veyra, and whether members keep to the Simple view.",
    },
    {
      id: "scope",
      icon: "filter",
      title: "Scope and sensitive data",
      says: "The environments and blocks the team sees, the sensitive data it may read, and its recent changes.",
      advanced: true,
    },
    {
      id: "sees",
      icon: "text",
      title: "What the team sees",
      says: "The team's access as it will be once saved, line by line.",
    },
    {
      id: "save",
      icon: "action",
      title: "Unsaved changes",
      says: "Each change not saved yet. Cancel undoes them; Save writes them and records them in the audit trail.",
    },
  ],
  more: {
    flow: [],
    terms: [
      { term: "Scope", meaning: "The environments and blocks members see; anything outside never leaves the server." },
      { term: "Area", meaning: "A part of Veyra, such as Logs or Settings, opened with None, View, or Edit." },
      {
        term: "Dependency map and Topology maps",
        meaning:
          "Two areas: the dependency map Veyra draws from telemetry, View at most; and the topology maps people draw, where Edit lets the team draw and arrange them, in the City too.",
      },
    ],
    guide,
  },
};
