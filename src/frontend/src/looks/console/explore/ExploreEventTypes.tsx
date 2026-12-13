import { useState, type ReactNode } from "react";
import { useLocation, useSearchParams } from "react-router";

import type { LogEventType, LogQueryTerm } from "../../../api/types";
import { useShell } from "../../../app/shellContext";
import { formatCount } from "../../../logs/format";
import { filtersFromUrl } from "../../../logs/logFilters";
import { addTerm, termText } from "../../../logs/queryText";
import { templateParts } from "../../../logs/templateParts";
import { useLogEventTypes, type EventTypeOrder } from "../../../logs/useLogEventTypes";
import { formatClockTime } from "../../../metrics/metricFormat";
import { HelpTip } from "../../../ui/HelpTip";
import { sliceHref } from "../../../time/sliceHref";
import {
  CountSpark,
  DataTable,
  type CountStep,
  type LeadOf,
  type TableColumn,
  type TableSort,
} from "../../../ui/instruments";

/** How many types the card lists at first, and after "Every type". */
const firstCount = 20;
const everyCount = 200;

/** How long a template may be before it is folded to two lines with Show all beside it. */
const foldLength = 160;

/** Props for {@link ExploreEventTypes}. */
export interface ExploreEventTypesProps {
  /** The query's terms as the server parsed them: with a `type:` term the lines are of one type already. */
  terms: LogQueryTerm[];
  /** The switch back to the lines, in the card's head; left out for the plain heading. */
  switcher?: ReactNode;
}

/**
 * The event types of Explore's Logs tab, Advanced only (ADR 0060 section 6): the message templates the query's lines
 * were written from, with how many lines each wrote over the range and their trend, newest first or most first, and
 * the ones first seen in the range marked New, as Seq's event types. The server counts and sorts; the order is in the
 * address. A row opens its lines, keeping the range.
 *
 * @param props - The query's terms.
 */
export function ExploreEventTypes({ terms, switcher }: ExploreEventTypesProps) {
  const [params, setParams] = useSearchParams();
  const { pathname } = useLocation();
  const { status } = useShell();
  const filters = filtersFromUrl(params);
  const order: EventTypeOrder = params.get("types") === "count" ? "count" : "newest";
  const every = params.get("typesAll") === "1";
  const oneType = terms.some((term) => term.field === "type");
  const read = useLogEventTypes(filters, status.environment, order, every ? everyCount : firstCount, !oneType);
  const types = read.types;
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());

  /** Opens or folds a long template again, in its row. */
  function toggle(type: string) {
    setUnfolded((current) => {
      const next = new Set(current);

      if (!next.delete(type)) {
        next.add(type);
      }

      return next;
    });
  }

  /** Changes one of the card's own parameters, keeping the rest of the view. */
  function change(name: string, value: string | null) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);

        if (value === null) {
          next.delete(name);
        } else {
          next.set(name, value);
        }

        return next;
      },
      { replace: true },
    );
  }

  const row: LeadOf<LogEventType> = (type) => {
    const next = new URLSearchParams(params);
    next.set("q", addTerm(filters.query, termText("type", type.type)));
    next.delete("typesAll");
    next.delete("list");

    return { href: `${pathname}?${next.toString()}`, says: "Click to show this type's lines" };
  };

  const stepMs = (types?.bucketSeconds ?? 3600) * 1000;
  const stepName = stepMs === 3_600_000 ? "hour" : stepMs === 86_400_000 ? "day" : "step";

  /** Where a bar of a type's trend leads: the type's lines in that step, with the rest of the view kept. */
  const stepOf =
    (type: LogEventType): LeadOf<CountStep> =>
    (step) => {
      const next = new URLSearchParams(params);
      next.set("q", addTerm(filters.query, termText("type", type.type)));
      next.delete("typesAll");
      next.delete("list");
      const until = new Date(Date.parse(step.at) + stepMs).toISOString();

      return {
        href: sliceHref(pathname, { from: step.at, to: until }, next),
        says: "Click to show this type's lines in it",
      };
    };

  const columns: TableColumn<LogEventType>[] = [
    {
      key: "template",
      title: "Template",
      main: true,
      sortable: false,
      cell: (type) => {
        const long = (type.template?.length ?? 0) > foldLength;
        const folded = long && !unfolded.has(type.type);

        return (
          <span className={folded ? "ex-type-template folded" : "ex-type-template"}>
            {type.new && <span className="ex-type-new">New</span>}
            {type.template === null ? (
              <span className="cn-meta">hidden for your teams</span>
            ) : (
              <TemplateText template={type.template} />
            )}
            {long && (
              <button type="button" className="link-button ex-type-fold" onClick={() => toggle(type.type)}>
                {folded ? "Show all" : "Show less"}
              </button>
            )}
          </span>
        );
      },
    },
    {
      key: "count",
      title: "Lines",
      align: "end",
      cell: (type) => formatCount(type.records),
    },
    {
      key: "trend",
      title: "Trend",
      sortable: false,
      priority: 2,
      cell: (type) => (
        <div className="ex-type-trend">
          <CountSpark
            title={`Lines of ${type.type} by ${stepName}`}
            steps={type.buckets.map((value, index) => ({ at: types?.bucketStarts[index] ?? "", value }))}
            stepMs={stepMs}
            format={(value) => `${formatCount(value)} lines`}
            step={stepOf(type)}
            height={22}
          />
        </div>
      ),
    },
    {
      key: "newest",
      title: "First seen",
      priority: 2,
      cell: (type) => <span className="ex-type-when">{formatClockTime(type.firstSeen)}</span>,
    },
    {
      key: "type",
      title: "Type",
      sortable: false,
      priority: 3,
      cell: (type) => (
        <span className="mono ex-type-id" title={type.type}>
          {type.type.slice(0, 8)}
        </span>
      ),
    },
  ];

  const sort: TableSort = { key: order, direction: "desc" };

  return (
    <section className="cn-card ex-types advanced-only" aria-labelledby="ex-types" data-assistant-part="event-types">
      <header>
        <h2 id="ex-types" className={switcher ? "visually-hidden" : undefined}>
          Event types
        </h2>
        {switcher}
        <HelpTip label="Event types">
          The message templates the lines were written from, as Serilog and .NET logging send them: one type for every
          template, whatever values fill it. Types first seen in the range are marked New, so a new kind of line stands
          out. Open one to see its lines, or search for it with type: and its 16 digits.
        </HelpTip>
        {types && types.since && <span className="cn-meta">Kept since {formatClockTime(types.since)}</span>}
      </header>
      {oneType ? (
        <p className="cn-empty">These lines are of one event type. Remove type: from the query to list every type.</p>
      ) : read.error ? (
        <p className="cn-empty">{read.error}</p>
      ) : (
        <DataTable
          label="Event types"
          columns={columns}
          rows={types?.items ?? []}
          rowKey={(type) => type.type}
          row={row}
          sort={sort}
          onSort={(next) => change("types", next.key === "count" ? "count" : null)}
          empty={read.loading ? "Reading the event types…" : "No line in the range carries a message template."}
        />
      )}
      {types?.more && !every && (
        <footer>
          <span>
            {types.items.length} {order === "count" ? "with the most lines" : "newest"}
          </span>
          <button type="button" className="link-button" onClick={() => change("typesAll", "1")}>
            Every type →
          </button>
        </footer>
      )}
    </section>
  );
}

/** Props for {@link TemplateText}. */
export interface TemplateTextProps {
  /** The message template. */
  template: string;
  /** The values that filled its holes on one line, by property name; the holes show their names when left out. */
  values?: Record<string, string>;
}

/**
 * A message template with its holes marked, as Seq draws it: each hole shows its property's name, or the value it had
 * on a line with the name in its title.
 *
 * @param props - The template and, for one line, its values.
 */
export function TemplateText({ template, values }: TemplateTextProps) {
  return (
    <span className="ex-template">
      {templateParts(template).map((part, index) =>
        part.kind === "text" ? (
          <span key={index}>{part.text}</span>
        ) : (
          <mark
            key={index}
            className="ex-template-hole"
            title={values?.[part.name] === undefined ? part.raw : `${part.raw} = ${values[part.name]}`}
          >
            {values?.[part.name] ?? part.raw}
          </mark>
        ),
      )}
    </span>
  );
}
