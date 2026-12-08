import type { AssistantEntry, PageReading } from "../../../assistant/entry";
import type { IntegrationList } from "../../../api/types";
import { serverStateWords } from "../../../settings/monitoringFormat";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/integrations/sqlserver.md";

/**
 * How the integrations stand now: a server whose reading fails needs a person; one waiting for its first data or
 * behind the current template does not.
 *
 * @param list - The integrations as the screen holds them.
 * @returns The line, and the list to start at when a server fails.
 */
export function readIntegrations(list: IntegrationList): PageReading {
  const failing = list.items.filter((item) => serverStateWords(item.state).tone === "bad");
  const behind = list.items.filter((item) => item.version !== item.latestVersion).length;
  const update = behind > 0 ? ` ${behind === 1 ? "One server has" : `${behind} servers have`} a newer template.` : "";

  if (failing.length > 0) {
    const first = failing[0];

    return {
      verdict: {
        headline: failing.length === 1 ? "One server is not read." : `${failing.length} servers are not read.`,
        text: `${first?.name ?? "A server"}: ${first ? serverStateWords(first.state).label.toLowerCase() : "failing"}. Open it to see why.`,
        tone: "bad",
      },
      start: "list",
    };
  }

  if (list.items.length === 0) {
    return {
      verdict: { headline: "No SQL Server yet.", text: "Add one to have Veyra's agents read it.", tone: "none" },
    };
  }

  return {
    verdict: { headline: "Every server is read.", text: `No integration fails.${update}`, tone: "ok" },
  };
}

/**
 * The Assistant's entry for the Integrations screen (ADR 0071): every SQL Server Veyra's agents read, how each
 * stands, and the way to add one.
 */
export const integrationsAssistant: AssistantEntry<IntegrationList> = {
  route: "integrations",
  name: "Integrations",
  purpose: "What Veyra's agents read for you, one row per SQL Server, and how each one stands.",
  parts: [
    {
      id: "state",
      icon: "action",
      title: "Add SQL Server",
      says: "The title and, for Admins, Add SQL Server, which opens the wizard that tests the connection before saving.",
    },
    {
      id: "list",
      icon: "table",
      title: "SQL Servers",
      says: "Each server with its state, its template version, its modules, and its agent. A name opens its package page.",
    },
  ],
  read: readIntegrations,
  more: {
    flow: ["SQL Server", "Veyra agent, read-only queries", "OpenTelemetry to Veyra"],
    terms: [
      {
        term: "Template",
        meaning: "The versioned set of reads a server is read with; Update moves it to the current one.",
      },
      { term: "Module", meaning: "A group of reads with its own interval, such as Queries or Backups." },
    ],
    guide,
  },
};
