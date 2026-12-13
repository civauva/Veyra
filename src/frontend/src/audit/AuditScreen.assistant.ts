import type { AssistantEntry, PageReading } from "../assistant/entry";
import type { AuditCheck } from "../api/types";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/guides/audit-trail.md";

/**
 * How the audit trail stands now, from the last check of its chain: a broken chain means a record was changed,
 * removed, or inserted afterwards, and needs a person at once.
 *
 * @param check - The last check of the chain.
 * @returns The line, and the chain to start at when it is broken.
 */
export function readAudit(check: AuditCheck): PageReading {
  if (!check.intact) {
    return {
      verdict: {
        headline: "The chain is broken.",
        text: `Record ${check.firstBad ?? "?"} does not match: a record was changed, removed, or inserted afterwards.`,
        tone: "bad",
      },
      start: "chain",
    };
  }

  return {
    verdict: {
      headline: "The chain is intact.",
      text: `${check.records} ${check.records === 1 ? "record" : "records"} checked; none was changed.`,
      tone: "ok",
    },
  };
}

/**
 * The Assistant's entry for the audit trail (ADR 0071): who did what, as services record it, the state of its
 * chain, the filters, and the records.
 */
export const auditAssistant: AssistantEntry<AuditCheck> = {
  route: "audit",
  name: "Audit trail",
  purpose: "Who did what, as services record it, kept a year unchanged. For Admins and the people they let read it.",
  parts: [
    {
      id: "chain",
      icon: "state",
      title: "The chain",
      says: "Beside the title: whether the records still match their hashes, from the last nightly check. Admins run Check now.",
    },
    {
      id: "filters",
      icon: "filter",
      title: "Filters",
      says: "At the top of the Records card: actor, action, target, and service, applied on the server. Export CSV gives the records the filters find.",
    },
    {
      id: "records",
      icon: "table",
      title: "The records",
      says: "Newest first. A time opens the record whole, with every attribute, its hashes, and its trace.",
    },
  ],
  read: readAudit,
  more: {
    flow: ["An application's audit.* log record", "Veyra, chained by hash", "Kept a year"],
    terms: [
      { term: "Chain", meaning: "Each record carries a hash of the one before it, so a change afterwards shows." },
      { term: "Actor", meaning: "Who did it, as the application names them in enduser.id." },
    ],
    guide,
  },
};
