import type { AssistantEntry, PageReading } from "../assistant/entry";
import type { DatabasesHeader } from "../api/types";

/** Where the guide is, for "More about this page". */
const guide = "https://github.com/civauva/Veyra/blob/main/docs/integrations/sqlserver.md";

/**
 * How the Databases screen stands now, from its header: silent servers first, then late backups, then blocking.
 *
 * @param header - The figures for every server the filters keep.
 * @returns The line, and the part to start at when something needs the person.
 */
export function readDatabases(header: DatabasesHeader): PageReading {
  const { servers, silent, lateBackups, lateBackupFirst, blockingChains, blockingServer } = header;

  if (silent > 0) {
    return {
      verdict: {
        headline: silent === 1 ? "One server silent." : `${silent} servers silent.`,
        text:
          silent === 1
            ? "Its agent sent nothing lately, so nothing on it is watched now. It leads the list."
            : "Their agents sent nothing lately, so nothing on them is watched now. They lead the list.",
        tone: "warn",
      },
      start: "list",
    };
  }

  if (lateBackups > 0) {
    return {
      verdict: {
        headline: lateBackups === 1 ? "One backup late." : `${lateBackups} backups late.`,
        text: lateBackupFirst
          ? `${lateBackupFirst.database} on ${lateBackupFirst.server} first. Backups late opens its server's Backups.`
          : "Backups late opens the server's Backups.",
        tone: "warn",
      },
      start: "figures",
    };
  }

  if (blockingChains > 0) {
    return {
      verdict: {
        headline: blockingChains === 1 ? "One blocking chain now." : `${blockingChains} blocking chains now.`,
        text: `${blockingServer ? `Most on ${blockingServer}. ` : ""}Blocking now opens the sessions that hold the locks.`,
        tone: "warn",
      },
      start: "figures",
    };
  }

  return {
    verdict: {
      headline: servers === 0 ? "No server yet." : "Every server reporting.",
      text:
        servers === 0
          ? "A server shows once an agent watches it."
          : "Backups in time and nothing blocked across the servers.",
      tone: servers === 0 ? "none" : "ok",
    },
  };
}

/** The Assistant's entry for the Databases screen (ADR 0071): every database server Veyra watches. */
export const databasesAssistant: AssistantEntry<DatabasesHeader> = {
  route: "databases",
  name: "Databases",
  purpose: "Every database server Veyra watches, with its databases, size, backups, and blocking.",
  parts: [
    {
      id: "state",
      icon: "state",
      title: "Its state",
      says: "The pill beside the name counts the findings, late backups and blocking; it opens the first one.",
    },
    {
      id: "figures",
      icon: "figures",
      title: "Figures",
      says: "Simple says how many servers need you and how many more are fine. Advanced: servers, databases and their size, backups late, and blocking now; each opens what it counts.",
    },
    {
      id: "filters",
      icon: "filter",
      title: "Find and filter",
      says: "A search by server; Advanced adds the engine, health, the order, and whether system databases count.",
    },
    {
      id: "list",
      icon: "table",
      title: "The servers",
      says: "Simple lists only the servers that need you, critical, warning, or silent, and says how many more are fine; Show them all switches to Advanced, which lists every one. Worst first. A row opens the server; its last backup opens Backups, blocking opens Blocking, CPU opens Live. A name an Admin gave it shows first, with its name in telemetry under it.",
    },
  ],
  read: readDatabases,
  more: {
    flow: ["The database server", "Veyra agent, DMV queries", "OTLP to Veyra"],
    terms: [
      { term: "Backup late", meaning: "A database whose last full backup is older than the backup rule allows." },
      { term: "Blocking chain", meaning: "A session holding locks that others wait for." },
    ],
    guide,
  },
};
