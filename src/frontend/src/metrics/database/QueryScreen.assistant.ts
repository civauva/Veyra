import type { AssistantEntry, PageReading } from "../../assistant/entry";
import type { DatabaseQuery } from "../../api/types";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/integrations/sqlserver.md";

/**
 * How one statement stands, from the tuning advisor's advice for it, the worst first (ADR 0044): a warning needs care,
 * a caution is worth knowing, and no advice is fine. Advice is never urgent, so it never reads as act now.
 *
 * @param query - The statement, as the server read it.
 * @returns The line, and the fixes to start at when there is advice.
 */
export function readQuery(query: DatabaseQuery): PageReading {
  const worst = query.advice[0];

  if (!worst) {
    return {
      verdict: {
        headline: "Nothing wrong shows.",
        text: "The tuning advisor found nothing in its plans or history.",
        tone: "ok",
      },
    };
  }

  const more = query.advice.length - 1;

  return {
    verdict: {
      headline: worst.severity === "warning" ? "Needs tuning." : "Could be faster.",
      text: `${worst.title}${more > 0 ? `, and ${more} more` : ""}. How to fix it lists what to do.`,
      tone: worst.severity === "warning" ? "warn" : "none",
    },
    start: "fix",
  };
}

/**
 * The Assistant's entry for one statement of a SQL Server (ADR 0071): what is wrong with it, how it ran over time, how
 * to fix it, who runs it, and its text.
 */
export const queryAssistant: AssistantEntry<DatabaseQuery> = {
  route: "query",
  name: "Statement",
  purpose: "One SQL statement of a server: what is wrong with it, how fast it ran over the range, and how to fix it.",
  question: (query) => `What slows ${query.name}, and how is it fixed?`,
  parts: [
    {
      id: "state",
      icon: "state",
      title: "What is wrong",
      says: "The worst thing the tuning advisor found, and why it costs time; green when nothing shows.",
    },
    {
      id: "totals",
      icon: "figures",
      title: "Totals",
      says: "Runs, total time, time, CPU, and reads per run, and how many plans SQL Server used.",
      advanced: true,
    },
    {
      id: "time",
      icon: "chart",
      title: "Time per run",
      says: "How long a run took over the range; the colour changes where SQL Server changed its plan. In Advanced a moment opens that plan.",
    },
    {
      id: "fix",
      icon: "action",
      title: "How to fix it",
      says: "The tuning advisor's advice, the worst first, each with why and what to do, and a script for a DBA to review.",
    },
    {
      id: "plans",
      icon: "table",
      title: "Plans",
      says: "Each plan with its operators in plan order and their share of the cost. A plan's chip opens it; .sqlplan downloads it.",
      advanced: true,
    },
    {
      id: "history",
      icon: "chart",
      title: "History from Query Store",
      says: "The time per run as Query Store kept it inside the database, over restarts, and what it waited on most.",
      advanced: true,
    },
    {
      id: "callers",
      icon: "people",
      title: "Who runs it",
      says: "The programs and machines seen running it, by their share of the live view's reads.",
    },
    {
      id: "statement",
      icon: "text",
      title: "The statement",
      says: "Its text as SQL Server reports it, which the figures above measure.",
    },
  ],
  read: readQuery,
  more: {
    flow: ["SQL Server's plan cache and Query Store", "Veyra agent, every minute", "Veyra's tuning advisor"],
    terms: [
      { term: "Plan", meaning: "How SQL Server runs the statement. A new plan is the usual reason it gets slower." },
      { term: "Reads", meaning: "8 KB pages read from memory or disk; far more than the rows returned means a scan." },
      { term: "Query Store", meaning: "The history SQL Server keeps in the database, over restarts." },
    ],
    guide,
  },
};
