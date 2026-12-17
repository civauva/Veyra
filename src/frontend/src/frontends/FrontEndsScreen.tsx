import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router";

import { api } from "../api/client";
import type { FrontEnd } from "../api/types";
import { useAssistantPage } from "../assistant";
import { useIsAdmin } from "../session/useIsAdmin";
import { BrowserApps } from "../settings/BrowserApps";
import { carryTime } from "../time/carryTime";
import { HelpTip } from "../ui/HelpTip";
import { DataTable, type TableColumn } from "../ui/instruments";
import { ScreenBar } from "../ui/ScreenBar";
import { ScreenHead } from "../ui/ScreenHead";
import { useViewMode } from "../ui/ViewToggle";
import { AddFrontEnd } from "./AddFrontEnd";
import { frontEndsAssistant } from "./FrontEndsScreen.assistant";
import {
  frontEndState,
  frontEndStateLabels,
  frontEndStateTones,
  whereWords,
  type FrontEndState,
} from "./frontEndWords";
import "../settings/monitoring.css";
import "../uptime/uptime.css";
import "./frontEnds.css";

/** How often the list asks again, so a front end turns green without a reload. */
const refreshMilliseconds = 15_000;

/** The figures across the top, one per state, worst first. */
const figures: { state: FrontEndState; help: string }[] = [
  {
    state: "refused",
    help: "Front ends with a page refused since the last one taken: a page on a site the front end does not list sent with its key. Open its row's settings in Advanced and allow the site, or give it a new key if the page is not yours.",
  },
  {
    state: "waiting",
    help: "Front ends added that have sent no page since Veyra last started. Open the app in a browser; check the address and the key if nothing arrives.",
  },
  { state: "receiving", help: "Front ends whose pages arrive." },
];

/**
 * The front ends (ADR 0087): the web apps people use in their browsers, each sending to Veyra's one address with a key
 * of its own. Admins add one here, in three steps, and change, re-key, or remove one in Advanced. A row opens the front
 * end's own page, its service's, with its errors, slow clicks, and Web Vitals.
 */
export function FrontEndsScreen() {
  const [viewMode] = useViewMode();
  const [params] = useSearchParams();
  const admin = useIsAdmin();
  const [list, setList] = useState<FrontEnd[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [version, setVersion] = useState(0);

  const load = useCallback((signal?: AbortSignal) => {
    api
      .frontEnds(signal)
      .then((listed) => {
        setList(listed);
        setError(null);
      })
      .catch((failure: unknown) => {
        if (!signal?.aborted) {
          setError(failure instanceof Error ? failure.message : String(failure));
        }
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    const timer = window.setInterval(() => load(controller.signal), refreshMilliseconds);

    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [load, version]);

  useAssistantPage(frontEndsAssistant, list, null);

  const counts = { refused: 0, waiting: 0, receiving: 0 };
  list?.forEach((frontEnd) => {
    counts[frontEndState(frontEnd)] += 1;
  });

  return (
    <main className="upt fe" data-view={viewMode}>
      <ScreenBar trail={[{ label: "Front ends" }]} view />
      <ScreenHead
        part="state"
        title="Front ends"
        beside={
          <HelpTip label="Front ends">
            Web apps that run in people&apos;s browsers, such as a Blazor WebAssembly, React, or Angular app. Each sends
            its errors, slow clicks, failed calls, and Web Vitals to Veyra&apos;s one address, the same your servers
            use, with a key of its own that can only send, only from where the app runs.
          </HelpTip>
        }
        sentence="What people use: web apps in their browsers, each sending with a key of its own."
        actions={
          admin && (
            <button type="button" className="button primary" onClick={() => setAdding(true)}>
              Add a front end
            </button>
          )
        }
      />

      <section className="up-figures fe-figures" aria-label="Figures" data-assistant-part="figures">
        {figures.map(({ state, help }) => (
          <article
            key={state}
            className={`up-figure ${frontEndStateTones[state] === "ok" ? "good" : frontEndStateTones[state]}`}
          >
            <header>
              <h2>{frontEndStateLabels[state]}</h2>
              <HelpTip label={frontEndStateLabels[state]}>{help}</HelpTip>
            </header>
            <p className="up-figure-value">{list ? counts[state] : "—"}</p>
          </article>
        ))}
      </section>

      {error && (
        <p className="up-error" role="alert">
          Could not refresh: {error}
        </p>
      )}

      <section className="up-list" aria-label="Front ends" data-assistant-part="list">
        <header>
          <h2>Front ends</h2>
          <HelpTip label="The front ends">
            Each front end with where it runs and whether its pages arrive. Counts start again when Veyra restarts. A
            row opens its page.
          </HelpTip>
        </header>
        {list === null ? (
          <p className="up-empty">Reading the front ends…</p>
        ) : list.length === 0 ? (
          <div className="up-empty">
            <p>
              No front end yet. Add the web app people use, and Veyra shows its errors, slow clicks, and Web Vitals.
            </p>
            {admin && (
              <button type="button" className="button" onClick={() => setAdding(true)}>
                Add the first front end
              </button>
            )}
          </div>
        ) : (
          <DataTable
            label="Front ends"
            columns={columns}
            rows={list}
            rowKey={(frontEnd) => frontEnd.id}
            row={(frontEnd) => ({
              href: carryTime(`/services/${encodeURIComponent(frontEnd.service)}`, params),
              says: "Click to open the front end",
            })}
            sort={null}
          />
        )}
      </section>

      {admin && (
        <section
          className="up-list advanced-only"
          aria-label="Settings of each front end"
          data-assistant-part="settings"
        >
          <header>
            <h2>Settings of each front end</h2>
            <HelpTip label="Settings of each front end">
              Its sites and this machine, its limits, the share of clicks traced, and its key. Change, give a new key,
              or remove a front end here. Admins only.
            </HelpTip>
          </header>
          <BrowserApps key={version} adds={false} />
        </section>
      )}

      {adding && (
        <AddFrontEnd
          onClose={() => {
            setAdding(false);
            setVersion((current) => current + 1);
          }}
          onAdded={() => load()}
        />
      )}
    </main>
  );
}

/** The columns: the front end, where it runs, its state, and its last hour. */
const columns: TableColumn<FrontEnd>[] = [
  {
    key: "name",
    title: "Front end",
    sortable: false,
    main: true,
    cell: (frontEnd) => (
      <span className="up-row-name">
        <strong>{frontEnd.name}</strong>
        <small>
          {frontEnd.service} · {frontEnd.environment}
        </small>
      </span>
    ),
  },
  { key: "where", title: "Runs on", sortable: false, priority: 2, cell: (frontEnd) => whereWords(frontEnd) },
  {
    key: "state",
    title: "State",
    sortable: false,
    cell: (frontEnd) => {
      const state = frontEndState(frontEnd);
      const tone = frontEndStateTones[state];

      return <span className={`up-pill ${tone === "ok" ? "good" : tone}`}>{frontEndStateLabels[state]}</span>;
    },
  },
  {
    key: "hour",
    title: "Last hour",
    sortable: false,
    align: "end",
    priority: 2,
    cell: (frontEnd) => {
      const { taken, refusedByOrigin, refusedByLimit } = frontEnd.lastHour;
      const refused = refusedByOrigin + refusedByLimit;

      return `${taken.toLocaleString("en")} taken${refused > 0 ? ` · ${refused.toLocaleString("en")} refused` : ""}`;
    },
  },
];
