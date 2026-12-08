import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { api } from "../api/client";
import type { AdviceSource, AdviceThing } from "../api/types";
import { useAssistantPage } from "../assistant";
import { readThingId, thingAddress } from "../things/thingId";
import { carryTime } from "../time/carryTime";
import { HelpTip } from "../ui/HelpTip";
import { PickChip } from "../ui/instruments";
import { ScreenBar } from "../ui/ScreenBar";
import { useKeptSimple, useViewMode } from "../ui/ViewToggle";
import { adviceAddress, adviceKinds, adviceSources, readAdviceFilters, type AdviceFilters } from "./adviceQuery";
import { adviceAssistant } from "./AdviceScreen.assistant";
import { AdviceRows } from "./AdviceRows";
import { countSentence, kindName, shortThingName, sourceName } from "./adviceWords";
import { useAdvice } from "./useAdvice";
import "./advice.css";

/** How many rows Simple lists (ADR 0058: Simple is short); the server sends no more. */
const simpleRows = 3;

/**
 * The Advice screen (ADR 0067), beside Incidents, Alerts, and Issues: everything Veyra recommends, from Advice-level
 * alerts, N+1 findings, SQL Server findings, and the tuning advisor, the worst and most helpful first. Nothing here is
 * urgent. Simple says how many recommendations there are on how many things, counts them per thing, and lists the top
 * three; Advanced lists every one with why it matters, its script, and since when, page by page. The filters are in
 * the address and sent to the server, which filters, orders, and cuts the list.
 */
export function AdviceScreen() {
  const [mode, setMode] = useViewMode();
  const keptSimple = useKeptSimple();
  const advanced = mode === "advanced";
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const filters = readAdviceFilters(params);
  const view = useAdvice({ ...filters, ...(advanced ? {} : { limit: simpleRows }) });
  const environments = useEnvironmentNames();
  const [now] = useState(() => new Date());
  const list = view.list;
  const picked = filters.thing ? readThingId(filters.thing) : null;
  const pickedName = picked ? shortThingName(picked.kind, picked.name) : null;
  useAssistantPage(adviceAssistant, list ?? null, null);

  /** Applies a choice: the address changes, and the list is read for it. */
  function change(next: Partial<AdviceFilters>) {
    void navigate(adviceAddress({ ...filters, ...next }, params), { replace: true });
  }

  /** Adds a source to the filter, or takes it out. */
  function toggleSource(source: AdviceSource) {
    const has = filters.sources.includes(source);

    change({ sources: has ? filters.sources.filter((one) => one !== source) : [...filters.sources, source] });
  }

  const environmentChoices = [
    ...new Set([...environments, ...(filters.environment ? [filters.environment] : [])]),
  ].sort();

  return (
    <main className="adv" data-view={mode}>
      <ScreenBar
        trail={
          pickedName
            ? [{ label: "Advice", to: adviceAddress({ ...filters, thing: null }, params) }, { label: pickedName }]
            : [{ label: "Advice" }]
        }
        view
      />
      <header className="adv-head" data-assistant-part="state">
        <div>
          <h1>
            Advice
            {list && list.total > 0 && <span className="adv-pill advice">{list.total}</span>}
          </h1>
          <p className="adv-lead">
            {list
              ? `${countSentence(list.total, list.things.length)}${pickedName ? ` for ${pickedName}` : ""}. `
              : "Reading the advice… "}
            Nothing here is urgent; each says why it matters and how to fix it.
          </p>
        </div>
      </header>

      {view.error && (
        <p className="adv-error" role="alert">
          Could not refresh: {view.error}
        </p>
      )}

      <div className="adv-filters" aria-label="Filters" role="group" data-assistant-part="filters">
        <div className="adv-seg" role="group" aria-label="Source">
          <button type="button" aria-pressed={filters.sources.length === 0} onClick={() => change({ sources: [] })}>
            All sources
          </button>
          {adviceSources.map((source) => (
            <button
              key={source}
              type="button"
              aria-pressed={filters.sources.includes(source)}
              onClick={() => toggleSource(source)}
            >
              {sourceName(source)}
            </button>
          ))}
        </div>
        {/* The three choices: in the row on a wide screen, one line of three on a phone. */}
        <div className="adv-choices">
          <label className="adv-filter">
            <span>Kind</span>
            <select
              value={filters.kind ?? ""}
              onChange={(event) => change({ kind: adviceKinds.find((kind) => kind === event.target.value) ?? null })}
            >
              <option value="">All things</option>
              {adviceKinds.map((kind) => (
                <option key={kind} value={kind}>
                  {kindName(kind)}
                </option>
              ))}
            </select>
          </label>
          <label className="adv-filter">
            <span>Environment</span>
            <select
              value={filters.environment ?? ""}
              onChange={(event) => change({ environment: event.target.value || null })}
            >
              <option value="">Every environment</option>
              {environmentChoices.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="adv-filter">
            <span>Order</span>
            <select
              value={filters.sort}
              onChange={(event) => change({ sort: event.target.value === "newest" ? "newest" : "impact" })}
            >
              <option value="impact">By impact</option>
              <option value="newest">Newest first</option>
            </select>
          </label>
        </div>
      </div>

      <div className="adv-columns">
        <section className="adv-card adv-list" aria-labelledby="adv-list-title" data-assistant-part="list">
          <header>
            <h2 id="adv-list-title">{pickedName ? `Advice for ${pickedName}` : "Recommendations"}</h2>
            <HelpTip label="Recommendations">
              What Veyra recommends, the most important first: a SQL Server finding or tuning advice its source calls a
              warning comes first, in amber, then the rest by how much each can save, then the newest. Each row says
              what to improve, why, and how; a row opens where it was found, keeping the time range. The server filters
              the list; Simple shows the top {simpleRows}.
            </HelpTip>
            {picked && pickedName && filters.thing && (
              <>
                <PickChip label={pickedName} onClear={() => change({ thing: null })} />
                <Link className="adv-to-thing" to={carryTime(thingAddress(picked), params)}>
                  Open {pickedName}&apos;s page ›
                </Link>
              </>
            )}
          </header>
          {view.rows === null ? (
            <p className="adv-empty">Reading the advice…</p>
          ) : view.rows.length === 0 ? (
            <p className="adv-empty">
              {filters.sources.length > 0 || filters.kind || filters.environment || filters.thing
                ? "No advice matches these filters."
                : "Nothing to improve right now. Veyra lists here what its rules, the N+1 search, the SQL Server findings, and the tuning advisor recommend."}
            </p>
          ) : (
            <AdviceRows label="Recommendations" rows={view.rows} showThing={!filters.thing} now={now} />
          )}
          {/* Simple keeps to the top few; the rest, page by page, are in Advanced. */}
          {!advanced && list && list.total > (view.rows?.length ?? 0) && (
            <footer>
              The top {view.rows?.length ?? 0} of {list.total}.{" "}
              {!keptSimple && (
                <button type="button" className="link-button" onClick={() => setMode("advanced")}>
                  All of them in the Advanced view
                </button>
              )}
            </footer>
          )}
          {advanced && view.hasMore && (
            <footer>
              <button type="button" className="link-button" onClick={view.loadMore} disabled={view.loadingMore}>
                {view.loadingMore ? "Loading…" : "Show more"}
              </button>
            </footer>
          )}
        </section>

        <section className="adv-card adv-things" aria-labelledby="adv-things-title" data-assistant-part="things">
          <header>
            <h2 id="adv-things-title">Per thing</h2>
            <HelpTip label="Per thing">
              How many recommendations each thing has under the filters above, the most first. Pick one to list only its
              advice; its page has an Advice area with the same rows.
            </HelpTip>
          </header>
          {list === null ? (
            <p className="adv-empty">Counting…</p>
          ) : list.things.length === 0 ? (
            <p className="adv-empty">No thing has advice.</p>
          ) : (
            <ul className="adv-thing-list" aria-label="Advice per thing">
              {list.things.map((thing) => (
                <ThingCount key={thing.thing} thing={thing} filters={filters} params={params} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}

/** Props for {@link ThingCount}. */
interface ThingCountProps {
  /** The thing and its count. */
  thing: AdviceThing;
  /** The screen's filters, which the thing's link keeps. */
  filters: AdviceFilters;
  /** The address's query, whose range the link keeps. */
  params: URLSearchParams;
}

/** One thing with its count, a link that filters the list to it; the picked one is marked. */
function ThingCount({ thing, filters, params }: ThingCountProps) {
  const picked = filters.thing === thing.thing;

  return (
    <li>
      <Link
        className={picked ? "adv-thing-count on" : "adv-thing-count"}
        to={adviceAddress({ ...filters, thing: picked ? null : thing.thing }, params)}
        aria-current={picked ? "true" : undefined}
        title={thing.environment ? `${thing.name} in ${thing.environment}` : thing.name}
      >
        <span className="adv-thing-kind">{thing.kind}</span>
        <span className="adv-thing-name">{shortThingName(thing.kind, thing.name)}</span>
        {thing.environment && <span className="adv-thing-env">{thing.environment}</span>}
        <b>{thing.count}</b>
      </Link>
    </li>
  );
}

/**
 * The environments to filter by, as the server lists them for the environment switcher; empty until read, and when
 * they could not be, so the filter still offers every environment.
 *
 * @returns The environments' names.
 */
function useEnvironmentNames(): string[] {
  const [names, setNames] = useState<string[]>([]);

  useEffect(() => {
    const controller = new AbortController();

    api
      .homeEnvironments("", controller.signal)
      .then((choices) => setNames(choices.environments.map((one) => one.name)))
      .catch(() => undefined);

    return () => controller.abort();
  }, []);

  return names;
}
