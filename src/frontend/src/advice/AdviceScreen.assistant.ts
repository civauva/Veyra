import type { AssistantEntry } from "../assistant/entry";
import type { AdviceList } from "../api/types";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/architecture/alerting.md#advice";

/**
 * The Assistant's entry for the Advice screen (ADR 0071): everything Veyra recommends, the most important first. Advice
 * is never urgent (ADR 0061), so the page has no line on how it stands.
 */
export const adviceAssistant: AssistantEntry<AdviceList> = {
  route: "advice",
  name: "Advice",
  purpose: "Everything Veyra recommends, from its rules, the N+1 search, SQL Server findings, and the tuning advisor.",
  parts: [
    {
      id: "state",
      icon: "state",
      title: "How many",
      says: "The pill counts the recommendations; the line under the title says on how many things.",
    },
    {
      id: "filters",
      icon: "filter",
      title: "Filters",
      says: "The source, the kind of thing, the environment, and the order. The server filters the list.",
    },
    {
      id: "list",
      icon: "list",
      title: "Recommendations",
      says: "What to improve, why, and how, the most important first. A row opens where it was found; Simple shows the top three, Advanced every one with its script.",
    },
    {
      id: "things",
      icon: "list",
      title: "Per thing",
      says: "How many recommendations each thing has. A thing lists only its advice; picked again, it clears.",
    },
  ],
  more: {
    flow: ["Advice alerts, N+1, SQL Server findings, tuning", "A sweep every 15 minutes", "One list, worst first"],
    terms: [
      { term: "Advice", meaning: "A recommendation. Never sent, never urgent." },
      { term: "Needs care", meaning: "A finding its source calls a warning; it comes first." },
      { term: "Impact", meaning: "Its share of the server's statement time, for tuning advice." },
    ],
    guide,
  },
};
