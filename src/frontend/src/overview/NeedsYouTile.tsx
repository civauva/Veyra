import type { RefObject } from "react";
import { Link, useSearchParams } from "react-router";

import type { Overview, ThingCounts, ThingListItem } from "../api/types";
import { engineName } from "../alerts/ruleWords";
import { needWords, seenAgo, thingItemPath } from "../resources/InventoryScreen";
import { HealthPill } from "../resources/ResourceScreen";
import { ThingName } from "../things/ThingName";
import { takesDisplayName } from "../things/useDisplayNames";
import { carryTime } from "../time/carryTime";
import { OverviewPanel } from "./OverviewPanel";

/** Each kind in a word, for the Kind column. */
const kindWords: Record<string, string> = {
  service: "Service",
  database: "Database server",
  host: "Host",
  container: "Container",
  job: "Job",
  check: "Uptime check",
};

/** A kind's list, which the line of the fine leads to, with its name for one and for many. */
interface FineList {
  /** The list's address. */
  to: string;
  /** How many of the kinds it lists are fine; null when the person may view none of them. */
  count: (fine: ThingCounts) => number | null;
  /** Its name for one thing. */
  one: string;
  /** Its name for several. */
  many: string;
}

/** Adds counts that may be closed to the person: null only when all of them are. */
function sum(...counts: (number | null)[]): number | null {
  const open = counts.filter((count): count is number => count !== null);

  return open.length === 0 ? null : open.reduce((total, count) => total + count, 0);
}

/** The lists the fine are on, in the order the line names them. Hosts and containers share one list. */
const fineLists: FineList[] = [
  { to: "/services", count: (fine) => fine.services, one: "service", many: "services" },
  { to: "/databases", count: (fine) => fine.databases, one: "database server", many: "database servers" },
  {
    to: "/hosts",
    count: (fine) => sum(fine.hosts, fine.containers),
    one: "host or container",
    many: "hosts and containers",
  },
  { to: "/jobs", count: (fine) => fine.jobs, one: "job", many: "jobs" },
  { to: "/uptime", count: (fine) => fine.checks, one: "uptime check", many: "uptime checks" },
];

/** Props for {@link NeedsYouTile}. */
export interface NeedsYouTileProps {
  /** What needs you from the Overview's one read; null until it answers. */
  needs: Overview["needsYou"];
  /** The table's body, measured for how many rows fit (VEY-81). */
  bodyRef: RefObject<HTMLDivElement | null>;
}

/**
 * What needs you, the Simple board's one list (ADR 0082): every thing of any kind with an open critical alert or
 * warning, or that went silent, worst first, as the server filters and orders it; and a line that says how many more
 * are fine and leads to their lists. Each row opens its thing and what is wrong opens the area of its page that says
 * what it means and how to fix it, both in the same range.
 *
 * @param props - What needs you and the body to measure.
 * @returns The tile.
 */
export function NeedsYouTile({ needs, bodyRef }: NeedsYouTileProps) {
  const [params] = useSearchParams();
  const now = new Date();

  return (
    <OverviewPanel
      title="What needs you"
      to="/inventory"
      part="needsYou"
      settled={needs !== null}
      help="Every thing you watch, of any kind, with an open critical alert or warning, or that sent nothing lately, worst first. A row opens the thing; what is wrong opens the part of its page that says what it means and how to fix it. Advice needs nobody and is left out. The line below counts the things that are fine and opens their lists; Advanced lists every thing of each kind."
      meta={needs ? `${needs.total.toLocaleString("en")} ${needs.total === 1 ? "needs" : "need"} you` : undefined}
      foot={needs && <NeedsYouFoot needs={needs} params={params} />}
      flush
      bodyRef={bodyRef}
    >
      {needs &&
        (needs.items.length === 0 ? (
          // Not an empty panel (ADR 0054): that nothing needs you is the answer, so it is never hidden.
          <p className="ov-empty ov-need-none">Nothing needs you.</p>
        ) : (
          <div className="ov-scroll">
            <table className="ov-table ov-need-table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col" className="opt">
                    Kind
                  </th>
                  <th scope="col">Health</th>
                  <th scope="col">What is wrong</th>
                  <th scope="col" className="opt">
                    Where
                  </th>
                </tr>
              </thead>
              <tbody>
                {needs.items.map((item) => (
                  <NeedsYouRow key={`${item.id}|${item.detail ?? ""}`} item={item} params={params} now={now} />
                ))}
              </tbody>
            </table>
          </div>
        ))}
    </OverviewPanel>
  );
}

/** Props for {@link NeedsYouRow}. */
interface NeedsYouRowProps {
  /** The thing. */
  item: ThingListItem;
  /** The address's query, whose range the links keep. */
  params: URLSearchParams;
  /** The current time, for how long a silent thing has been silent. */
  now: Date;
}

/** One thing that needs you: its name opens it, and what is wrong opens the area of its page that lights. */
function NeedsYouRow({ item, params, now }: NeedsYouRowProps) {
  const words = needWords(item);

  return (
    <tr data-health={item.silent ? "silent" : item.health.toLowerCase()}>
      <td>
        <Link className="ov-name" to={carryTime(thingItemPath(item), params)}>
          {takesDisplayName(item.kind) ? (
            <ThingName kind={item.kind} name={item.name} telemetry="title">
              {item.label}
            </ThingName>
          ) : (
            item.label
          )}
        </Link>
      </td>
      <td className="opt ov-need-muted">{kindWords[item.kind] ?? item.kind}</td>
      <td>
        <HealthPill health={item.health} silent={item.silent} />
      </td>
      <td>
        {words ? (
          <Link
            className={item.health === "Critical" ? "ov-need-words ov-need-link ov-bad" : "ov-need-words ov-need-link"}
            to={carryTime(thingItemPath(item, item.area), params)}
          >
            {words}
          </Link>
        ) : item.silent && item.lastSeen ? (
          <span className="ov-need-words ov-need-muted">Last heard {seenAgo(item.lastSeen, now)}</span>
        ) : (
          <span className="ov-need-muted">—</span>
        )}
      </td>
      <td className="opt ov-need-muted">
        {item.detail === null ? "—" : item.kind === "database" ? engineName(item.detail) : item.detail}
      </td>
    </tr>
  );
}

/** Props for {@link NeedsYouFoot}. */
interface NeedsYouFootProps {
  /** What needs you. */
  needs: NonNullable<Overview["needsYou"]>;
  /** The address's query, whose range the links keep. */
  params: URLSearchParams;
}

/**
 * The tile's foot: how many more need you than the rows show, leading to Inventory's Simple list; then how many more
 * are fine, each kind leading to its list. A kind the person's teams do not open is neither counted nor offered.
 */
function NeedsYouFoot({ needs, params }: NeedsYouFootProps) {
  const more = needs.total - needs.items.length;
  const lists = fineLists
    .map((list) => ({ list, count: list.count(needs.fine) }))
    .filter((entry): entry is { list: FineList; count: number } => entry.count !== null && entry.count > 0);
  const fine = lists.reduce((total, entry) => total + entry.count, 0);

  return (
    <p className="ov-need-foot">
      {more > 0 && (
        <Link className="ov-need-more" to={carryTime("/inventory", params)}>
          {more.toLocaleString("en")} more {more === 1 ? "needs" : "need"} you →
        </Link>
      )}
      {fine === 0 ? (
        needs.total === 0 && <span className="ov-need-fine">Nothing is watched here yet.</span>
      ) : (
        <span className="ov-need-fine">
          {needs.total === 0
            ? `All ${fine.toLocaleString("en")} are fine: `
            : `${fine.toLocaleString("en")} more ${fine === 1 ? "is" : "are"} fine: `}
          {lists.map(({ list, count }, index) => (
            <span key={list.to}>
              {index > 0 && " · "}
              <Link to={carryTime(list.to, params)}>
                {count.toLocaleString("en")} {count === 1 ? list.one : list.many}
              </Link>
            </span>
          ))}
        </span>
      )}
    </p>
  );
}
