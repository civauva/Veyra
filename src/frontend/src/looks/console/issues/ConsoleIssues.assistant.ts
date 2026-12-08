import type { AssistantEntry, PageReading } from "../../../assistant/entry";
import type { IssueItem } from "../../../api/types";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/architecture/alerting.md#issues";

/**
 * How the Issues screen stands now, from its open issues of the range: one that came back after it was resolved, or
 * is new in a release, needs a look first. Open issues alone are not judged: they are errors to fix, not an outage.
 *
 * @param items - The open issues of the range.
 * @returns The line, and the list to start at when an issue came back or is new in a release.
 */
export function readIssues(items: IssueItem[]): PageReading {
  const regressed = items.filter((one) => one.regressedAt !== null).length;
  const fresh = items.filter((one) => one.newInRelease).length;

  if (regressed > 0) {
    return {
      verdict: {
        headline: regressed === 1 ? "One issue came back." : `${regressed} issues came back.`,
        text: "Resolved before, seen again since; the row says the release it came back in.",
        tone: "warn",
      },
      start: "list",
    };
  }

  if (fresh > 0) {
    return {
      verdict: {
        headline: fresh === 1 ? "One issue is new in a release." : `${fresh} issues are new in a release.`,
        text: "First seen in their service's latest release.",
        tone: "warn",
      },
      start: "list",
    };
  }

  if (items.length > 0) {
    return {
      verdict: {
        headline: items.length === 1 ? "One issue open." : `${items.length} issues open.`,
        text: "None came back or is new in a release; the most errors are first.",
        tone: "none",
      },
    };
  }

  return { verdict: { headline: "No open issue.", text: "No service logged an exception in this range.", tone: "ok" } };
}

/** The Assistant's entry for the Issues screen (ADR 0071): errors of one kind from one place, the most first. */
export const issuesAssistant: AssistantEntry<IssueItem[]> = {
  route: "issues",
  name: "Issues",
  purpose: "Errors of one kind from one place, grouped as they arrive, so each can be fixed and resolved once.",
  parts: [
    {
      id: "state",
      icon: "text",
      title: "Issues",
      says: "The title, and one line on what an issue is: errors of one kind from one place. Resolve one when it is fixed.",
    },
    {
      id: "states",
      icon: "filter",
      title: "State",
      says: "Open, resolved, ignored, or all. The server filters the list.",
    },
    {
      id: "list",
      icon: "table",
      title: "The issues",
      says: "The issues of the range, the most errors first, with where they are and whether they came back. A title opens the issue; Advanced adds users, a trend, and first seen.",
    },
  ],
  read: readIssues,
  more: {
    flow: [
      "A service logs an exception",
      "Veyra joins it to its issue within seconds",
      "By service, type, and function",
    ],
    terms: [
      { term: "Issue", meaning: "Errors of one exception type caught in one function of one service." },
      { term: "Regression", meaning: "A resolved issue seen again, with the release it came back in." },
      { term: "New in a release", meaning: "First seen in its service's latest release (service.version)." },
    ],
    guide,
  },
};
