import type { AssistantEntry } from "../assistant/entry";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/guides/teams-and-access.md";

/**
 * The Assistant's entry for Users & teams (ADR 0071): who can sign in and how well their accounts are protected, and
 * the teams that decide what each person sees and may change.
 */
export const usersAssistant: AssistantEntry<null> = {
  route: "users",
  name: "Users & teams",
  purpose: "Who can sign in, how well their accounts are protected, and the teams that decide what each sees.",
  parts: [
    {
      id: "tabs",
      icon: "people",
      title: "People and Teams",
      says: "Switches between the people and the teams. Admins add a user or a new team beside it.",
    },
    {
      id: "posture",
      icon: "state",
      title: "Security",
      says: "How many use a second factor and the rule that requires it. Admins change the rule here.",
    },
    {
      id: "roles",
      icon: "figures",
      title: "Roles",
      says: "How many people are Admins, Editors, and Viewers, as one bar.",
    },
    {
      id: "filters",
      icon: "filter",
      title: "Find and show",
      says: "Find a person by name or email, or show only those without a second factor, locked, or switched off.",
    },
    {
      id: "people",
      icon: "people",
      title: "People",
      says: "A badge per person with their role, second factor, teams, and last activity. A badge opens the person beside it.",
    },
    {
      id: "person",
      icon: "people",
      title: "The person",
      says: "The chosen person's overview, sign-ins, sessions, and history. Admins change the role, teams, or password, or switch the account off.",
    },
    {
      id: "teams",
      icon: "table",
      title: "Teams",
      says: "Every team with its members and areas; Advanced adds scope and sensitive data. A team opens it.",
    },
  ],
  more: {
    flow: [],
    terms: [
      {
        term: "Viewer",
        meaning: "Reads only, whatever a team gives. Editors change; Admins see and change everything.",
      },
      { term: "Team", meaning: "Names what its members see and which areas they open. Teams add up." },
    ],
    guide,
  },
};
