import { type CSSProperties, type FormEvent, useCallback, useEffect, useState } from "react";

import type { TraceService } from "../../../api/types";
import { instantOfWall, wallOf } from "../../../app/time";
import { displayZone } from "../../../time/zone";
import {
  nextOrder,
  orderColumn,
  type TraceColumn,
  type TraceFilters,
  type TraceShow,
} from "../../../traces/traceFilters";
import { showChoices } from "../../../traces/traceWords";
import { usePopover } from "../../../ui/usePopover";

/** The widest a column's filter panel gets; narrower on a phone. */
const panelWidth = 248;

/** The room under the funnel below which the panel opens above it instead, when there is more room there. */
const roomWanted = 240;

/** The gap between the funnel and the panel, and between the panel and the window's edge. */
const gap = 6;
const edge = 8;

/** Props for {@link TraceColumnHeader}. */
export interface TraceColumnHeaderProps {
  /** The column. */
  column: TraceColumn;
  /** Its heading, such as `Duration`. */
  label: string;
  /** The heading cell's classes, such as `num wide`. */
  className?: string;
  /** What the person chose: the order the list is in and its filters. */
  filters: TraceFilters;
  /** The services of the window, from the server, to pick from. */
  services: TraceService[];
  /** Called with the filters and order to apply. */
  onChange: (next: TraceFilters) => void;
}

/**
 * A heading of the trace list that sorts and filters by its column (VEY-165, ADR 0057). The heading sorts by the
 * column, and again the other way; an arrow shows the order. A funnel, seen on hover or focus and while its filter is
 * on, opens the column's filter. Both fit in the heading's own padding, so the headings keep their size; the server
 * orders and filters, and the chips above the list show the same filters.
 *
 * @param props - See {@link TraceColumnHeaderProps}.
 * @returns The heading cell.
 */
export function TraceColumnHeader({ column, label, className, filters, services, onChange }: TraceColumnHeaderProps) {
  const sorted = orderColumn(filters.order);
  const active = sorted.column === column;
  const sort = active ? (sorted.descending ? "descending" : "ascending") : "none";

  return (
    <th scope="col" className={className ? `tr-th ${className}` : "tr-th"} aria-label={label} aria-sort={sort}>
      <button
        type="button"
        className="tr-sort"
        aria-label={`Sort by ${label.toLowerCase()}`}
        onClick={() => onChange({ ...filters, order: nextOrder(filters.order, column) })}
      >
        {label}
        {active && (
          <span className="tr-sort-arrow" aria-hidden="true">
            {sorted.descending ? "↓" : "↑"}
          </span>
        )}
      </button>
      <ColumnFilter column={column} label={label} filters={filters} services={services} onChange={onChange} />
    </th>
  );
}

/** Props for {@link ColumnFilter}. */
type ColumnFilterProps = Omit<TraceColumnHeaderProps, "className">;

/** The funnel of a heading and the filter panel it opens. */
function ColumnFilter({ column, label, filters, services, onChange }: ColumnFilterProps) {
  const { open, close, toggle, rootRef, buttonRef } = usePopover();
  const [place, setPlace] = useState<CSSProperties>({});
  const on = filtered(column, filters);
  const name = `Filter ${label.toLowerCase()}`;

  // The list scrolls sideways inside its card, which would cut a panel off, so the panel is placed on the page by its
  // funnel, and follows it while anything scrolls or the window changes size. It opens under the funnel, or above it
  // when the window has no room below; it never runs off the window, and scrolls inside itself when it is taller.
  const placeUnder = useCallback(() => {
    if (!buttonRef.current) {
      return;
    }

    const box = buttonRef.current.getBoundingClientRect();
    const width = Math.min(panelWidth, window.innerWidth - 2 * edge);
    const left = Math.max(edge, Math.min(box.right - width, window.innerWidth - width - edge));
    const below = window.innerHeight - box.bottom - gap - edge;
    const above = box.top - gap - edge;

    setPlace(
      below < roomWanted && above > below
        ? { bottom: window.innerHeight - box.top + gap, left, width, maxHeight: above, overflowY: "auto" }
        : { top: box.bottom + gap, left, width, maxHeight: Math.max(below, 0), overflowY: "auto" },
    );
  }, [buttonRef]);

  function press() {
    if (!open) {
      placeUnder();
    }

    toggle();
  }

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    window.addEventListener("scroll", placeUnder, true);
    window.addEventListener("resize", placeUnder);

    return () => {
      window.removeEventListener("scroll", placeUnder, true);
      window.removeEventListener("resize", placeUnder);
    };
  }, [open, placeUnder]);

  return (
    <div ref={rootRef} className={on ? "tr-th-filter on" : "tr-th-filter"}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={name}
        aria-pressed={on}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={press}
      >
        <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true">
          <path d="M2 3h12l-4.6 5.4V13l-2.8-1.4V8.4Z" />
        </svg>
      </button>
      {open && (
        <div className="tr-th-panel" role="dialog" aria-label={name} style={place}>
          <FilterForm
            column={column}
            filters={filters}
            services={services}
            onApply={(next) => {
              close(true);
              onChange(next);
            }}
          />
        </div>
      )}
    </div>
  );
}

/** Props for {@link FilterForm}. */
interface FilterFormProps {
  /** The column filtered. */
  column: TraceColumn;
  /** What the person chose. */
  filters: TraceFilters;
  /** The services of the window. */
  services: TraceService[];
  /** Called with the filters to apply. */
  onApply: (next: TraceFilters) => void;
}

/** The fields of one column's filter, applied together with Apply or Enter, or cleared with Clear. */
function FilterForm({ column, filters, services, onApply }: FilterFormProps) {
  const zone = displayZone();
  const [text, setText] = useState(filters.name);
  const [service, setService] = useState(filters.services[0] ?? "");
  const [show, setShow] = useState<TraceShow>(filters.show);
  const [least, setLeast] = useState(initialLeast(column, filters));
  const [most, setMost] = useState(initialMost(column, filters));
  const [from, setFrom] = useState(filters.from ? wallOf(filters.from, zone) : "");
  const [to, setTo] = useState(filters.to ? wallOf(filters.to, zone) : "");
  const start = instantOfWall(from, zone);
  const end = instantOfWall(to, zone);
  const inRange = (from === "" && to === "") || (start !== null && end !== null && Date.parse(start) < Date.parse(end));
  const count = (value: string) => (value.trim() === "" ? null : Number(value));
  const valid =
    column === "start"
      ? inRange
      : column === "spans" || column === "duration"
        ? [least, most].every((value) => value.trim() === "" || Number(value) >= (column === "spans" ? 1 : 0))
        : true;

  function next(cleared: boolean): TraceFilters {
    switch (column) {
      case "start":
        return cleared || from === "" ? { ...filters, from: null, to: null } : { ...filters, from: start, to: end };
      case "name":
        return { ...filters, name: cleared ? "" : text.trim() };
      case "service":
        return { ...filters, services: cleared || service === "" ? [] : [service] };
      case "spans":
        return {
          ...filters,
          minSpans: cleared ? null : count(least),
          maxSpans: cleared ? null : count(most),
        };
      case "duration":
        return { ...filters, minMs: cleared ? null : count(least), maxMs: cleared ? null : count(most) };
      default:
        return { ...filters, show: cleared ? "all" : show };
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();

    if (valid) {
      onApply(next(false));
    }
  }

  return (
    <form className="tr-th-form" onSubmit={submit}>
      {column === "start" && (
        <>
          <label>
            <span>From</span>
            <input type="datetime-local" value={from} onChange={(event) => setFrom(event.target.value)} />
          </label>
          <label>
            <span>To</span>
            <input type="datetime-local" value={to} onChange={(event) => setTo(event.target.value)} />
          </label>
          <p>Inside the range, in {zone}. Clear goes back to the range.</p>
        </>
      )}
      {column === "name" && (
        <label>
          <span>Contains</span>
          <input type="search" value={text} onChange={(event) => setText(event.target.value)} />
        </label>
      )}
      {column === "service" && (
        <label>
          <span>Service</span>
          <select value={service} onChange={(event) => setService(event.target.value)}>
            <option value="">All</option>
            {service && !services.some((one) => one.service === service) && <option value={service}>{service}</option>}
            {services.map((one) => (
              <option key={one.service} value={one.service}>
                {one.service}
              </option>
            ))}
          </select>
        </label>
      )}
      {(column === "spans" || column === "duration") && (
        <div className="tr-th-pair">
          <label>
            <span>At least</span>
            <input
              type="number"
              inputMode="numeric"
              min={column === "spans" ? 1 : 0}
              step={1}
              value={least}
              onChange={(event) => setLeast(event.target.value)}
            />
          </label>
          <label>
            <span>At most</span>
            <input
              type="number"
              inputMode="numeric"
              min={column === "spans" ? 1 : 0}
              step={1}
              value={most}
              onChange={(event) => setMost(event.target.value)}
            />
          </label>
          <p>
            {column === "spans"
              ? "Spans of each trace. Counted among the newest 20,000 traces of the range."
              : "Milliseconds the trace took."}
          </p>
        </div>
      )}
      {column === "status" && (
        <label>
          <span>Show</span>
          <select value={show} onChange={(event) => setShow(event.target.value as TraceShow)}>
            {showChoices.map(([value, words]) => (
              <option key={value} value={value}>
                {words}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="tr-th-actions">
        <button type="button" className="link-button" onClick={() => onApply(next(true))}>
          Clear
        </button>
        <button type="submit" className="cn-button primary" disabled={!valid}>
          Apply
        </button>
      </div>
    </form>
  );
}

/**
 * Whether a column's filter is on.
 *
 * @param column - The column.
 * @param filters - What the person chose.
 * @returns Whether it narrows the list.
 */
function filtered(column: TraceColumn, filters: TraceFilters): boolean {
  switch (column) {
    case "start":
      return filters.from !== null && filters.to !== null;
    case "name":
      return filters.name !== "";
    case "service":
      return filters.services.length > 0;
    case "spans":
      return filters.minSpans !== null || filters.maxSpans !== null;
    case "duration":
      return filters.minMs !== null || filters.maxMs !== null;
    default:
      return filters.show !== "all";
  }
}

function initialLeast(column: TraceColumn, filters: TraceFilters): string {
  const value = column === "spans" ? filters.minSpans : column === "duration" ? filters.minMs : null;

  return value === null ? "" : String(value);
}

function initialMost(column: TraceColumn, filters: TraceFilters): string {
  const value = column === "spans" ? filters.maxSpans : column === "duration" ? filters.maxMs : null;

  return value === null ? "" : String(value);
}
