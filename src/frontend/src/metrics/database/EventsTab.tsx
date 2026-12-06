import { rulePath } from "../../alerts/rulePath";
import { api } from "../../api/client";
import type { AlertRule, MetricRange, ServerEvent } from "../../api/types";
import { formatClockTime } from "../metricFormat";
import { rangeSearch, rangeWords } from "../metricRange";
import { useMetricData } from "../useMetricData";
import { PanelHead } from "./helpNames";
import { areaHref } from "./leads";
import { SensitiveText } from "../../ui/HiddenValue";
import { DataTable, type Lead, type TableColumn } from "../../ui/instruments";

/** Props for {@link EventsTab}. */
export interface EventsTabProps {
  /** The engine. */
  engine: string;
  /** The server. */
  server: string;
  /** The range. */
  range: MetricRange;
  /** Whether the Advanced view is on. */
  advanced: boolean;
}

/** The events' columns in the Simple view: when, and what happened in words, which leads to what it stands for. */
const eventColumns: TableColumn<ServerEvent>[] = [
  { key: "at", title: "When", sortable: false, cell: (event) => formatClockTime(event.at) },
  {
    key: "words",
    title: "What happened",
    sortable: false,
    main: true,
    cell: (event) => <span className={`live-event ${event.severity}`}>{event.words}</span>,
  },
];

/** The Advanced view adds the event's name, its error or wait, and SQL Server's message in full. */
const eventDetailColumns: TableColumn<ServerEvent>[] = [
  ...eventColumns,
  { key: "name", title: "Event", sortable: false, priority: 3, cell: (event) => event.name },
  {
    key: "error",
    title: "Error or wait",
    sortable: false,
    priority: 2,
    cell: (event) =>
      [
        event.error ? `error ${event.error}` : "",
        event.errorSeverity ? `severity ${event.errorSeverity}` : "",
        event.wait,
      ]
        .filter(Boolean)
        .join(" · ") || "–",
  },
  {
    key: "message",
    title: "Message",
    sortable: false,
    priority: 2,
    cell: (event) => (
      <span className="live-message">
        <SensitiveText value={event.message} />
      </span>
    ),
  },
];

/**
 * A SQL Server's Events tab (ADR 0020, area 11): what its built-in system_health session recorded, in the shared table
 * (ADR 0058). The Simple view keeps the events that need a look, in words; the Advanced view lists every event with its
 * fields and message. An event leads to what it stands for: its rule's fix, or a deadlock to the server's deadlocks
 * in Advanced and to how to fix them in Simple. The events carry no session or statement, so none leads to one.
 */
export function EventsTab({ engine, server, range, advanced }: EventsTabProps) {
  // The server leaves out the events that need nothing in the Simple view (VEY-67).
  const { data, error } = useMetricData(
    `events-${engine}-${server}-${range}`,
    (signal) => api.databaseEvents(engine, server, range, !advanced, signal),
    { choices: String(advanced) },
  );

  if (!data) {
    return error ? (
      <p className="metrics-error" role="alert">
        The events could not be loaded: {error}
      </p>
    ) : null;
  }

  const shown = data;
  // Each event's place, found once, keys its row: two events may share a moment and a name.
  const places = new Map(shown.map((event, index) => [event, index]));
  // The tab is given its range; what an event leads to opens over the same one.
  const current = new URLSearchParams(rangeSearch(range));
  const block = `${engine} ${server}`;
  const leadOf = (event: ServerEvent): Lead | null => {
    const rule = eventRule(event);

    if (rule) {
      return { href: `${rulePath(rule, { kind: "database", name: block })}#fix`, says: "Click to see how to fix it" };
    }

    // The deadlocks' list is Advanced on Console's Blocking, so Simple leads to what they mean and how to fix them.
    if (/deadlock/i.test(event.name) && !advanced) {
      return {
        href: `${rulePath("db-deadlocks", { kind: "database", name: block })}#fix`,
        says: "Click to see how to fix it",
      };
    }

    if (/deadlock/i.test(event.name)) {
      return {
        href: areaHref(engine, server, "blocking", current, { hash: "blocking-deadlocks-part" }),
        says: "Click to see the deadlock",
      };
    }

    return null;
  };

  return (
    <section className="metric-panel" aria-labelledby="events-head">
      <PanelHead
        id="events-head"
        name="Events"
        help={
          "What SQL Server's built-in system_health session recorded, read every minute: " +
          "errors of severity 20 and above, errors 823 and 824 (damaged pages), memory " +
          "errors, lock waits over 30 seconds, non-yielding schedulers, and security and " +
          "connectivity records. Any severe or memory error needs a DBA at once."
        }
      >
        <span>from SQL Server&apos;s system_health session, {rangeWords(range, "over")}</span>
      </PanelHead>
      <DataTable
        label="Events"
        columns={advanced ? eventDetailColumns : eventColumns}
        rows={shown}
        rowKey={(event) => `${event.at}-${places.get(event)}`}
        row={leadOf}
        sort={null}
        empty={`No error, long wait, or failed login ${rangeWords(range, "over")}.`}
      />
    </section>
  );
}

/**
 * The rule that explains an event that needs a look (VEY-83): a failed login, a memory error, a severe error, or a
 * long lock wait. Events that need nothing have none.
 *
 * @param event - The event.
 * @returns The rule, or null.
 */
export function eventRule(event: ServerEvent): AlertRule | null {
  if (event.severity === "ok") {
    return null;
  }

  if (/login/i.test(event.name) || /login failed/i.test(event.message)) {
    return "db-login-failures";
  }

  if ([701, 802, 8645, 8651].includes(event.error) || /memory/i.test(event.name)) {
    return "db-memory-error";
  }

  if (event.errorSeverity >= 17) {
    return "db-severe-error";
  }

  return event.wait ? "db-blocking" : null;
}
