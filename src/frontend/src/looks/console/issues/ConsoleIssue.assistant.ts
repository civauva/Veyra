import type { AssistantEntry } from "../../../assistant/entry";
import type { IssueDetails } from "../../../api/types";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/architecture/alerting.md#issues";

/**
 * The Assistant's entry for an issue (ADR 0071): what it is and where, its figures and errors over the range, the
 * stack trace of its latest error, its routes, and its latest errors.
 */
export const issueAssistant: AssistantEntry<IssueDetails> = {
  route: "issue",
  name: "Issue",
  purpose: "One issue: errors of one kind from one place, how often they happen, and where in the code.",
  question: ({ issue }) =>
    `Where does ${issue.type.split(".").at(-1) ?? issue.type} happen in ${issue.service}, and is it still happening?`,
  parts: [
    {
      id: "head",
      icon: "state",
      title: "The issue",
      says: "Its title, service, function, and exception type, and whether it is resolved, ignored, or came back. Editors resolve, ignore, or reopen it here.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Figures",
      says: "Errors and users in the range, first and last seen with their releases. Errors opens them in Explore.",
    },
    {
      id: "trend",
      icon: "chart",
      title: "Over the range",
      says: "Its errors in equal parts of the range, oldest at the left. A part opens its errors in Explore.",
    },
    {
      id: "stack",
      icon: "text",
      title: "Stack trace",
      says: "The latest error's stack trace, the framework's frames folded away. A frame of the service's own opens its code when a code source is set.",
    },
    {
      id: "routes",
      icon: "list",
      title: "Routes",
      says: "The routes it happened on, the most first.",
      advanced: true,
    },
    {
      id: "errors",
      icon: "text",
      title: "Latest errors",
      says: "Its latest log records in the range. Show all opens them in Explore.",
      advanced: true,
    },
  ],
  more: {
    flow: ["A service logs an exception", "Joined to its issue within seconds", "Errors per hour kept 30 days"],
    terms: [
      { term: "Issue", meaning: "Errors of one exception type caught in one function of one service." },
      { term: "Resolve", meaning: "Say it is fixed; seen again, it opens as a regression." },
      { term: "Ignore", meaning: "Stop listing it as open; it stays ignored when seen again." },
    ],
    guide,
  },
};
