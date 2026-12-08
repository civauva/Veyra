import type { AssistantEntry } from "../assistant/entry";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/guides/teams-and-access.md";

/**
 * The Assistant's entry for one person's access (ADR 0071): their teams, what they may open area by area, and, in
 * Advanced, the scope and sensitive data their teams give together.
 */
export const personAssistant: AssistantEntry<null> = {
  route: "person",
  name: "Person",
  purpose: "What one person may see and open, and which of their teams gives each part.",
  parts: [
    {
      id: "head",
      icon: "people",
      title: "The person",
      says: "Their role, email, and teams; a team opens it. Admins change their teams or view Veyra as them, read only.",
    },
    {
      id: "areas",
      icon: "table",
      title: "Effective access",
      says: "Each area with the level they get, the most any team gives, capped by their role. Advanced adds which team gives it.",
    },
    {
      id: "scope",
      icon: "filter",
      title: "Scope",
      says: "The environments and blocks their teams cover together.",
      advanced: true,
    },
    {
      id: "sensitive",
      icon: "key",
      title: "Sensitive data",
      says: "Which kinds of sensitive data they see, and the team that gives each.",
      advanced: true,
    },
    {
      id: "add-up",
      icon: "text",
      title: "Teams add up",
      says: "How their teams combine: Edit in one beats View in another, and the role caps it.",
    },
  ],
  more: {
    flow: [],
    terms: [
      { term: "Effective access", meaning: "What the person gets once all their teams and their role are added up." },
      { term: "View as", meaning: "Veyra as the person sees it, read only, until the Admin leaves the preview." },
    ],
    guide,
  },
};
