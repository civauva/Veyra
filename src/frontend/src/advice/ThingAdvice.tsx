import { useId, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { HelpTip } from "../ui/HelpTip";
import { useViewMode } from "../ui/ViewToggle";
import { thingAdviceAddress } from "./adviceQuery";
import { AdviceRows } from "./AdviceRows";
import { useAdvice } from "./useAdvice";
import "./advice.css";

/** How many rows Simple lists on a thing's page; the server sends no more. */
const simpleRows = 5;

/** Props for {@link ThingAdvice}. */
export interface ThingAdviceProps {
  /** The thing's id, as pins name it, such as `database::microsoft.sql_server sql-01`. */
  thing: string;
  /** Its name as its page shows it, such as `sql-01`. */
  name: string;
}

/**
 * How many recommendations, and how many of them need care.
 *
 * @param total - The rows.
 * @param warnings - The rows at the Warning level among those read.
 * @returns For example `5 recommendations; 1 needs care.` or `2 recommendations; none is urgent.`
 */
function areaSentence(total: number, warnings: number): string {
  const count = `${total} recommendation${total === 1 ? "" : "s"}`;

  return warnings > 0
    ? `${count}; ${warnings} ${warnings === 1 ? "needs" : "need"} care.`
    : `${count}; none is urgent.`;
}

/**
 * A thing's Advice area (ADR 0067): its rows of the Advice list, the most important first, as the Advice screen shows
 * them, and the way to that screen filtered to the thing. Simple lists the top five; Advanced every row, page by page,
 * with why, the script, and since when. Each row opens its source, keeping the time range.
 *
 * @param props - The thing's id and name.
 * @returns The area.
 */
export function ThingAdvice({ thing, name }: ThingAdviceProps) {
  const [mode] = useViewMode();
  const advanced = mode === "advanced";
  const [params] = useSearchParams();
  const title = useId();
  const [now] = useState(() => new Date());
  const view = useAdvice({
    sources: [],
    kind: null,
    environment: null,
    thing,
    sort: "impact",
    ...(advanced ? {} : { limit: simpleRows }),
  });
  const rows = view.rows;
  const warnings = rows?.filter((row) => row.severity === "Warning").length ?? 0;

  return (
    <section className="adv-card adv-area" aria-labelledby={title} data-view={mode}>
      <header>
        <h2 id={title}>Advice for {name}</h2>
        <HelpTip label="Advice">
          What Veyra recommends for {name}: Advice-level alerts, N+1 findings of its routes, and for a SQL Server its
          findings and the tuning advisor&apos;s advice, the most important first. Nothing here is urgent. A row opens
          where it was found, keeping the time range; the Advice screen lists every thing&apos;s advice.
        </HelpTip>
      </header>
      {view.error && (
        <p className="adv-error" role="alert">
          Could not refresh: {view.error}
        </p>
      )}
      {rows === null ? (
        <p className="adv-empty">Reading the advice…</p>
      ) : rows.length === 0 ? (
        <p className="adv-empty">Nothing to improve on {name} right now.</p>
      ) : (
        <>
          <p className="adv-area-lead">{areaSentence(view.list?.total ?? rows.length, warnings)}</p>
          <AdviceRows label={`Advice for ${name}`} rows={rows} showThing={false} now={now} />
        </>
      )}
      <footer>
        {advanced && view.hasMore && (
          <button type="button" className="link-button" onClick={view.loadMore} disabled={view.loadingMore}>
            {view.loadingMore ? "Loading…" : "Show more"}
          </button>
        )}
        <Link className="adv-to-screen" to={thingAdviceAddress(thing, params)}>
          All advice for {name} on the Advice screen ›
        </Link>
      </footer>
    </section>
  );
}
