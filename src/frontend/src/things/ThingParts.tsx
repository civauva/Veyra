import { useId, useState } from "react";
import { Link, useSearchParams } from "react-router";

import type { AreaHealth, ThingSummary } from "../api/types";
import { useSession } from "../session/useSession";
import { carryTime } from "../time/carryTime";
import "./things.css";

/** One area a kind's page offers (ADR 0058). */
export interface AreaChoice {
  /** Its id, as the address and the server name it: `now`, `routes`, `backups`. */
  id: string;
  /** Its name on the strip. */
  label: string;
  /** Whether only Advanced shows it. */
  advanced?: boolean;
}

/**
 * The Advice area (ADR 0067): every kind's page offers it, and its strip shows it when the thing has advice, so a link
 * to it opens even before the thing's summary says so.
 */
export const adviceArea: AreaChoice = { id: "advice", label: "Advice" };

/**
 * The area an address opens.
 *
 * @param areas - The areas the kind's page offers, Now first.
 * @param asked - The area the address names; none for Now.
 * @returns That area, the Advice area, which every kind's page offers, or Now when the address names none of them.
 */
export function openArea(areas: AreaChoice[], asked: string | undefined): AreaChoice {
  const now = areas[0];

  if (!now) {
    throw new Error("A kind's page offers at least its Now.");
  }

  return areas.find((area) => area.id === asked) ?? (asked === adviceArea.id ? adviceArea : now);
}

/**
 * The areas a thing's strip shows: the kind's own, and Advice when the thing has any or the Advice area is open
 * (ADR 0067).
 *
 * @param areas - The kind's areas.
 * @param summary - The thing's summary, which lists `advice` when it has advice; null until read.
 * @param open - The open area's id.
 * @returns The areas, with Advice last when it shows.
 */
function withAdvice(areas: AreaChoice[], summary: ThingSummary | null, open: string): AreaChoice[] {
  const listed = summary?.areas.some((state) => state.area === adviceArea.id && state.alerts > 0) ?? false;
  const offered = areas.some((area) => area.id === adviceArea.id);

  return !offered && (listed || open === adviceArea.id) ? [...areas, adviceArea] : areas;
}

/**
 * Where a link inside a thing's page leads, keeping the view: the time range and the environment.
 *
 * @param path - The path.
 * @param params - The open page's query.
 * @returns The path with the range and the environment.
 */
export function keepView(path: string, params: URLSearchParams): string {
  const kept = carryTime(path, params);
  const environment = params.get("environment");

  return environment ? `${kept}${kept.includes("?") ? "&" : "?"}environment=${encodeURIComponent(environment)}` : kept;
}

/** How each health of an area is said, and its dot: red, amber, or blue for advice (ADR 0061). */
const healthWords: Record<AreaHealth, { word: string; tone: string }> = {
  Critical: { word: "critical", tone: "bad" },
  Warning: { word: "warning", tone: "warn" },
  Advice: { word: "advice", tone: "advice" },
  Ok: { word: "healthy", tone: "ok" },
};

/** Props for {@link AreaStrip}. */
interface AreaStripProps {
  /** The areas the kind's page offers, in their own order. */
  areas: AreaChoice[];
  /** The open area's id. */
  open: string;
  /** The thing's summary, which orders the areas and gives their states; null until read. */
  summary: ThingSummary | null;
  /** Where an area's page is. */
  pathOf(area: string): string;
}

/**
 * What an area's count says to a screen reader: its open alerts, or for the Advice area its recommendations.
 *
 * @param area - The area's id.
 * @param word - Its state in a word, such as `critical`.
 * @param count - Its count.
 * @returns For example `critical, 3 open alerts` or `5 recommendations`.
 */
function countWords(area: string, word: string, count: number): string {
  return area === adviceArea.id
    ? `${count} ${count === 1 ? "recommendation" : "recommendations"}`
    : `${word}, ${count} open ${count === 1 ? "alert" : "alerts"}`;
}

/**
 * The strip of a thing's areas (ADR 0058): Now first, then the rest worst first as the server ranks them, each with
 * its state and how many open alerts belong to it, said in words for screen readers too. The open area is marked;
 * areas only Advanced shows carry `advanced-only`. Every link keeps the range and the environment. The Advice area
 * (ADR 0067) shows when the summary lists it, or while it is open, with a blue dot and how many recommendations it holds.
 *
 * @param props - The areas, the open one, the summary, and where each area is.
 */
export function AreaStrip({ areas, open, summary, pathOf }: AreaStripProps) {
  const [params] = useSearchParams();
  const describedBy = useId();
  const states = new Map(summary?.areas.map((state) => [state.area, state]) ?? []);
  const rank = new Map(summary?.areas.map((state, index) => [state.area, index]) ?? []);
  const ordered = [...withAdvice(areas, summary, open)].sort(
    (a, b) =>
      Number(b.id === "now") - Number(a.id === "now") ||
      (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER) ||
      areas.indexOf(a) - areas.indexOf(b),
  );

  return (
    <nav className="thing-strip" aria-label="Areas">
      <ul>
        {ordered.map((area) => {
          const state = states.get(area.id);
          // Advice is a recommendation, blue whatever the server calls its health (ADR 0061).
          const words = state ? (area.id === adviceArea.id ? healthWords.Advice : healthWords[state.health]) : null;
          const marked = area.id === open;
          const description = `${describedBy}-${area.id}`;

          return (
            <li key={area.id} className={area.advanced ? "advanced-only" : undefined}>
              <Link
                to={keepView(pathOf(area.id), params)}
                className={marked ? "thing-area on" : "thing-area"}
                aria-current={marked ? "page" : undefined}
                aria-describedby={state && state.alerts > 0 ? description : undefined}
              >
                {words && state && state.alerts > 0 && (
                  <span className={`thing-dot ${words.tone}`} aria-hidden="true" />
                )}
                {area.label}
                {state && state.alerts > 0 && (
                  <span className={`thing-count ${words?.tone ?? ""}`} aria-hidden="true">
                    {state.alerts}
                  </span>
                )}
              </Link>
              {state && state.alerts > 0 && (
                <span id={description} className="visually-hidden">
                  {countWords(area.id, words?.word ?? "", state.alerts)}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Props for {@link ThingLine}. */
interface ThingLineProps {
  /** The thing's summary. */
  summary: ThingSummary;
  /** Where an area's page is. */
  pathOf(area: string): string;
  /**
   * Whether the page itself says the thing fails, as a job whose last run failed or a check that is down. Without an
   * open alert the line then says nothing, rather than that nothing needs the person.
   */
  failing?: boolean;
}

/**
 * Counted, with the right word.
 *
 * @param count - How many.
 * @param word - The word for one.
 * @returns For example `2 warnings`.
 */
function counted(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/**
 * The one line of a thing's row (ADR 0058): "Nothing needs you", or how many open alerts need the person, leading to
 * the worst area.
 *
 * @param props - The summary, where each area is, and whether the page says the thing fails.
 */
export function ThingLine({ summary, pathOf, failing = false }: ThingLineProps) {
  const [params] = useSearchParams();
  // Advice is a recommendation and needs nobody (ADR 0061); its areas carry a blue dot instead.
  const open = summary.criticals + summary.warnings;

  if (open === 0 && failing) {
    return null;
  }

  if (open === 0) {
    return <p className="thing-line ok">Nothing needs you</p>;
  }

  const words = [
    summary.criticals > 0 ? `${summary.criticals} critical` : null,
    summary.warnings > 0 ? counted(summary.warnings, "warning") : null,
  ]
    .filter(Boolean)
    .join(" and ");
  const worst = summary.areas.find((area) => area.alerts > 0)?.area ?? "now";

  return (
    <p className={summary.criticals > 0 ? "thing-line bad" : "thing-line warn"}>
      <Link to={keepView(pathOf(worst), params)}>{`${words} ${open === 1 ? "needs" : "need"} you`}</Link>
    </p>
  );
}

/** Props for {@link PinButton}. */
interface PinButtonProps {
  /** The thing's id, `kind:environment:name`. */
  id: string;
}

/**
 * "☆ Pin" on a thing's page, and "★ Pinned" once it is (ADR 0058): the thing is added to or taken off the person's
 * menu at once. When the server refuses, as it does an eleventh pin, the menu goes back and the button says why.
 */
export function PinButton({ id }: PinButtonProps) {
  const session = useSession();
  const [error, setError] = useState<string | null>(null);
  const pinned = session.state.status === "signedIn" && (session.state.session.pins ?? []).includes(id);

  function toggle() {
    setError(null);
    session
      .setPinned(id, !pinned)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "The pin could not be saved."));
  }

  return (
    <span className="thing-pin-wrap">
      <button type="button" className={pinned ? "thing-pin on" : "thing-pin"} aria-pressed={pinned} onClick={toggle}>
        <span aria-hidden="true">{pinned ? "★ " : "☆ "}</span>
        {pinned ? "Pinned" : "Pin"}
      </button>
      {error && (
        <span className="thing-pin-error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
