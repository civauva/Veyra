import type { AdviceKind, AdviceRow, AdviceSource } from "../api/types";
import { formatClock } from "../logs/format";
import { localDay, shortDate } from "../time/zone";

/*
 * The words of the Advice list (ADR 0067): what each source is called and means, where a row opens, and since when.
 */

/**
 * A source as people say it.
 *
 * @param source - The source.
 * @returns For example `Tuning advice`.
 */
export function sourceName(source: AdviceSource): string {
  switch (source) {
    case "Alert":
      return "Advice alert";
    case "NPlusOne":
      return "N+1";
    case "SqlServer":
      return "SQL Server finding";
    case "Tuning":
      return "Tuning advice";
  }
}

/**
 * What a source is and where its rows come from, for its question mark.
 *
 * @param source - The source.
 * @returns A few sentences.
 */
export function sourceHelp(source: AdviceSource): string {
  switch (source) {
    case "Alert":
      return (
        "An alert at the Advice level (ADR 0061): a rule saw something worth improving, such as a disk that fills in " +
        "weeks or a query that ran long. Advice is never sent and never counts against health. The row opens the " +
        "alert, with what it means and how to fix it."
      );
    case "NPlusOne":
      return (
        "A route that runs the same statement many times in one request, found in its newest traces every 5 " +
        "minutes. One query that loads everything at once is usually much faster. The row opens the route."
      );
    case "SqlServer":
      return (
        "A finding Veyra worked out from the SQL Server's configuration, security, storage, indexes, waits, or " +
        "live sessions. The list is refreshed every 15 minutes, so a fix shows here up to 15 minutes after it shows " +
        "on the server's page. The row opens the server's area that shows it."
      );
    case "Tuning":
      return (
        "Veyra's tuning advisor read the plans and figures of the server's busiest statements over the last 24 " +
        "hours. The share is how much of the server's statement time the fix can save at most. Review each script " +
        "before running it. The row opens the statement."
      );
  }
}

/** A SQL Server area's name after "Open", by the last part of its address. */
const areaWords: Record<string, string> = {
  server: "server settings",
  configuration: "server settings",
  storage: "storage",
  indexes: "indexes",
  live: "live sessions",
  waits: "waits",
  queries: "queries",
  blocking: "blocking",
  backups: "backups",
  jobs: "jobs",
  events: "events",
};

/**
 * Where a row opens, as its link says it.
 *
 * @param row - The row.
 * @returns For example `Open statement`, `Open route`, `Open alert`, or `Open storage`.
 */
export function openWords(row: AdviceRow): string {
  const path = row.link.split(/[?#]/)[0] ?? "";

  if (row.source === "Alert" || path.startsWith("/alerts/")) {
    return "Open alert";
  }

  if (path.includes("/routes/")) {
    return "Open route";
  }

  if (path.includes("/queries/")) {
    return "Open statement";
  }

  const last = path.split("/").filter(Boolean).at(-1) ?? "";
  const area = areaWords[last];

  return area ? `Open ${area}` : "Open";
}

/**
 * A thing's name, short: a database server without its engine.
 *
 * @param kind - The thing's kind.
 * @param name - Its name; for a database server, its engine and server.
 * @returns For example `sql-01` or `orders-api`.
 */
export function shortThingName(kind: AdviceKind, name: string): string {
  if (kind !== "database") {
    return name;
  }

  const space = name.indexOf(" ");

  return space < 0 ? name : name.slice(space + 1);
}

/**
 * How many recommendations there are on how many things.
 *
 * @param total - The rows.
 * @param things - The things they are on.
 * @returns For example `14 recommendations on 6 things`, or `No advice`.
 */
export function countSentence(total: number, things: number): string {
  if (total === 0) {
    return "No advice";
  }

  return `${total} recommendation${total === 1 ? "" : "s"} on ${things} thing${things === 1 ? "" : "s"}`;
}

/**
 * Since when a row has been seen: its clock today, otherwise its date, in the display zone.
 *
 * @param instant - The first sighting, or when it came back.
 * @param now - The current instant.
 * @returns For example `since 06:10` or `since Dec 3`.
 */
export function sinceWords(instant: string, now: Date): string {
  return localDay(instant) === localDay(now) ? `since ${formatClock(instant)}` : `since ${shortDate(instant)}`;
}

/**
 * A kind of thing as the filter names it.
 *
 * @param kind - The kind.
 * @returns For example `Database servers`.
 */
export function kindName(kind: AdviceKind): string {
  switch (kind) {
    case "service":
      return "Services";
    case "database":
      return "Database servers";
    case "host":
      return "Hosts";
    case "container":
      return "Containers";
    case "job":
      return "Jobs";
    case "check":
      return "Checks";
  }
}
