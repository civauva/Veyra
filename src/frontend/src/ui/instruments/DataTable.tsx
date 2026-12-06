import { useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router";

import { Mark, useOpenLead, type LeadOf } from "./marks";
import "./instruments.css";

/** The order the server sorts a table's rows in. */
export interface TableSort {
  /** The column's key. */
  key: string;
  /** Lowest first, or highest first. */
  direction: "asc" | "desc";
}

/** One column of a {@link DataTable}. */
export interface TableColumn<T> {
  /** What the column is; the server sorts by it, so it is the name the request's sort parameter takes. */
  key: string;
  /** Its heading. */
  title: string;
  /** The cell of a row. */
  cell: (row: T) => ReactNode;
  /**
   * How much the column matters when the table is narrow (ADR 0058, full page): 1 always shows, 2 goes below 720
   * pixels of table width, 3 below 1100. 1 when left out.
   */
  priority?: 1 | 2 | 3;
  /** Numbers line up at the end; words at the start, as when left out. */
  align?: "start" | "end";
  /** Whether the server can sort by it; true when left out. */
  sortable?: boolean;
  /** The direction a first click sorts in: highest first when left out, as "slowest first". */
  firstDirection?: "asc" | "desc";
  /** Whether the row's mark is in this column, as the route's name; the first column's when no column says. */
  main?: boolean;
}

/** Props for {@link DataTable}. */
export interface DataTableProps<T> {
  /** What the table lists; it names the table. */
  label: string;
  /** The columns, in order. */
  columns: TableColumn<T>[];
  /** The rows, in the order the server sorted them; the table never sorts or hides rows. */
  rows: T[];
  /** A row's unique key. */
  rowKey: (row: T) => string;
  /** Where a row leads: the item's own page. */
  row: LeadOf<T>;
  /** The order the rows came in, or null when the server's default; marks its column's heading. */
  sort: TableSort | null;
  /** Asks the server for another order; together with `sortHref`, or alone. Without either, headings do not sort. */
  onSort?: (sort: TableSort) => void;
  /** The address of another order, for headings that are links, as {@link useSortParam} builds. */
  sortHref?: (sort: TableSort) => string;
  /** The key of the row opened beside the table, marked. */
  selected?: string | null;
  /** What shows when there are no rows. */
  empty?: ReactNode;
  /** A row's ID, for a link that points at it, as `#container-shop-worker`; none when left out. */
  rowId?: (row: T) => string | undefined;
  /** More classes for a row, as the severity of its open alert; none when left out. */
  rowClass?: (row: T) => string | undefined;
}

/** The order a heading asks for: the other direction when its column is sorted, its first direction otherwise. */
function nextSort<T>(column: TableColumn<T>, sort: TableSort | null): TableSort {
  if (sort?.key === column.key) {
    return { key: column.key, direction: sort.direction === "asc" ? "desc" : "asc" };
  }

  return { key: column.key, direction: column.firstDirection ?? "desc" };
}

/** The heading's sort state for screen readers. */
function ariaSort<T>(column: TableColumn<T>, sort: TableSort | null): "ascending" | "descending" | undefined {
  if (sort?.key !== column.key) {
    return undefined;
  }

  return sort.direction === "asc" ? "ascending" : "descending";
}

/**
 * A table whose every column sorts on the server (ADR 0058, ADR 0057). A heading asks for its order through `onSort`
 * or `sortHref`; the rows come back sorted, and the table draws them as they came. Each column has a priority, and the
 * lowest go first on narrow screens. A row opens the item's own page: its main cell is the link, and a click anywhere
 * on the row opens it. The rows' links are one Tab stop: the up and down arrows move between them, Home and End go to
 * the first and the last, Enter opens one, and Escape leaves the rows.
 */
export function DataTable<T>({
  label,
  columns,
  rows,
  rowKey,
  row,
  sort,
  onSort,
  sortHref,
  selected = null,
  empty,
  rowId,
  rowClass,
}: DataTableProps<T>) {
  const frame = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(0);
  const open = useOpenLead();
  const mainIndex = Math.max(
    0,
    columns.findIndex((column) => column.main),
  );
  const leads = rows.map((one) => row(one));
  const firstLeading = leads.findIndex((lead) => lead !== null);
  const roving = leads[focused] ? focused : firstLeading;

  function moved(event: KeyboardEvent<HTMLTableSectionElement>) {
    const marks = [
      ...(frame.current?.querySelectorAll<HTMLElement>(
        "tbody [data-mark=row][data-lead=href], tbody [data-mark=row][data-lead=action]",
      ) ?? []),
    ];
    const at = marks.indexOf(document.activeElement as HTMLElement);

    if (event.key === "Escape") {
      event.preventDefault();
      frame.current?.focus();

      return;
    }

    if (at < 0) {
      return;
    }

    const next = nextRow(event.key, at, marks.length - 1);

    if (next !== null) {
      event.preventDefault();
      marks[next]?.focus();
    }
  }

  function clicked(event: MouseEvent<HTMLTableRowElement>, index: number) {
    const lead = leads[index];
    const target = event.target as HTMLElement;

    // A click on the row's link or on a control inside a cell is theirs; anywhere else on the row opens it.
    if (!lead || target.closest("a, button, input, select, textarea, [role=button]")) {
      return;
    }

    open(lead);
  }

  return (
    <div className="ins-table" data-instrument="data-table" ref={frame} tabIndex={-1} data-surface="">
      <table aria-label={label}>
        <thead>
          <tr>
            {columns.map((column) => (
              <Heading key={column.key} column={column} sort={sort} onSort={onSort} sortHref={sortHref} />
            ))}
          </tr>
        </thead>
        <tbody onKeyDown={moved}>
          {rows.map((one, index) => {
            const key = rowKey(one);
            const lead = leads[index] ?? null;

            return (
              <tr
                key={key}
                id={rowId?.(one)}
                className={
                  [lead ? "leads" : "", key === selected ? "selected" : "", rowClass?.(one) ?? ""]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                // A plain table has no selection to announce; the picked row is the current one, as a page in a list.
                aria-current={key === selected ? "true" : undefined}
                onClick={(event) => clicked(event, index)}
              >
                {columns.map((column, place) => (
                  <td
                    key={column.key}
                    data-priority={column.priority ?? 1}
                    className={column.align === "end" ? "end" : undefined}
                  >
                    {place === mainIndex ? (
                      <Mark
                        kind="row"
                        lead={lead}
                        className="ins-row-mark"
                        tabIndex={index === roving ? 0 : -1}
                        onShow={(how) => {
                          if (how === "focus") {
                            setFocused(index);
                          }
                        }}
                      >
                        {column.cell(one)}
                      </Mark>
                    ) : (
                      column.cell(one)
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 && empty && <div className="ins-table-empty">{empty}</div>}
    </div>
  );
}

/** Props for {@link Heading}. */
interface HeadingProps<T> {
  /** The column. */
  column: TableColumn<T>;
  /** The order the rows came in. */
  sort: TableSort | null;
  /** Asks the server for another order. */
  onSort?: (sort: TableSort) => void;
  /** The address of another order. */
  sortHref?: (sort: TableSort) => string;
}

/** A column's heading: a link or a button that asks for the column's order when the server can sort by it. */
function Heading<T>({ column, sort, onSort, sortHref }: HeadingProps<T>) {
  const open = useOpenLead();
  const sortable = column.sortable !== false && (onSort !== undefined || sortHref !== undefined);
  const next = nextSort(column, sort);
  const body = (
    <>
      {column.title}
      {sort?.key === column.key && <span aria-hidden="true">{sort.direction === "asc" ? " ▲" : " ▼"}</span>}
    </>
  );
  let content: ReactNode = column.title;

  if (sortable && sortHref) {
    const href = sortHref(next);

    content = (
      <a
        href={href}
        data-control=""
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey) {
            return;
          }

          event.preventDefault();

          if (onSort) {
            onSort(next);
          } else {
            open({ href, says: "" });
          }
        }}
      >
        {body}
      </a>
    );
  } else if (sortable) {
    content = (
      <button type="button" data-control="" onClick={() => onSort?.(next)}>
        {body}
      </button>
    );
  }

  return (
    <th
      scope="col"
      data-priority={column.priority ?? 1}
      className={column.align === "end" ? "end" : undefined}
      aria-sort={ariaSort(column, sort)}
    >
      {content}
    </th>
  );
}

/** The row an arrow, Home, or End moves to, or null for any other key. */
function nextRow(key: string, at: number, last: number): number | null {
  switch (key) {
    case "ArrowDown":
      return Math.min(last, at + 1);
    case "ArrowUp":
      return Math.max(0, at - 1);
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return null;
  }
}

/** What {@link useSortParam} gives a screen. */
export interface SortParam {
  /** The order the address holds, or the default. */
  sort: TableSort | null;
  /** Puts an order into the address; the screen's data hook sends it to the server. */
  setSort: (sort: TableSort) => void;
  /** The address of an order, for headings that are links. */
  sortHref: (sort: TableSort) => string;
}

/**
 * A table's order, kept in the address as `sort=p95.desc` (ADR 0058), so Back, a reload, and a shared link show the
 * same order. The screen sends it to the server, which sorts; the table never sorts in the browser.
 *
 * @param key - The search parameter, `sort` when left out; tables on one screen use keys of their own.
 * @param fallback - The order when the address names none; null for the server's default.
 * @returns The order and the ways to change it.
 */
export function useSortParam(key: string = "sort", fallback: TableSort | null = null): SortParam {
  const [params, setParams] = useSearchParams();
  const sort = readSort(params.get(key)) ?? fallback;

  return {
    sort,
    setSort: (next) =>
      setParams((current) => {
        const kept = new URLSearchParams(current);

        kept.set(key, writeSort(next));

        return kept;
      }),
    sortHref: (next) => {
      const kept = new URLSearchParams(params);

      kept.set(key, writeSort(next));

      return `?${kept.toString()}`;
    },
  };
}

/** An order as the address writes it, as `p95.desc`. */
export function writeSort(sort: TableSort): string {
  return `${sort.key}.${sort.direction}`;
}

/** An order the address names, or null for anything else. */
export function readSort(value: string | null): TableSort | null {
  const match = value === null ? null : /^(.+)\.(asc|desc)$/.exec(value);

  if (!match || !match[1]) {
    return null;
  }

  return { key: match[1], direction: match[2] as "asc" | "desc" };
}
