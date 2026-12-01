import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import type { CheckState, UptimeCheck } from "../api/types";
import { useTimeInBar } from "../app/shellContext";
import { rangeOf, withRange } from "../metrics/metricRange";
import { RangePicker } from "../metrics/RangePicker";
import { useMayEdit } from "../session/useMayEdit";
import { carryTime } from "../time/carryTime";
import { HelpTip } from "../ui/HelpTip";
import { ScreenBar } from "../ui/ScreenBar";
import { useViewMode } from "../ui/ViewToggle";
import { CheckEditor } from "./CheckEditor";
import {
  certificateWords,
  checkPath,
  kindLabels,
  msWords,
  sinceWords,
  stateLabels,
  stateTones,
  targetWords,
  uptimeWords,
} from "./uptimeWords";
import { stateChoices, useUptimeChecks, useUptimeChoices } from "./useUptime";
import "./uptime.css";

/** The figures across the top: one per state, each narrowing the list to it. */
const figures: { state: CheckState; help: string }[] = [
  {
    state: "down",
    help: "Checks whose target failed as many times in a row as they allow, or whose Windows service stopped. Each has an open alert.",
  },
  { state: "up", help: "Checks whose target answered as expected on their last run." },
  {
    state: "waiting",
    help: "Checks that have not run yet, and Windows services that have sent no event since they were added.",
  },
  { state: "paused", help: "Checks that are switched off. They keep their history and raise no alert." },
];

/**
 * The uptime checks (ADR 0049): what Veyra checks itself, and the Windows services agents watch. Down checks come
 * first; the figures count each state and narrow the list to it. The search and the state are request parameters, so
 * the server filters. Editors add a check from here.
 */
export function UptimeScreen() {
  const [viewMode] = useViewMode();
  const [params, setParams] = useSearchParams();
  const timeInBar = useTimeInBar();
  const choices = useUptimeChoices();
  const { list, error, reload } = useUptimeChecks(choices);
  const mayEdit = useMayEdit("uptime");
  const [adding, setAdding] = useState(false);
  const filtered = choices.q !== "" || choices.state !== null;

  return (
    <main className="upt" data-view={viewMode}>
      <ScreenBar trail={[{ label: "Uptime" }]} view>
        {!timeInBar && (
          <RangePicker
            value={rangeOf(params)}
            onChange={(next) => setParams((current) => withRange(current, next), { replace: true })}
          />
        )}
      </ScreenBar>
      <header className="up-head">
        <div>
          <h1>Uptime</h1>
          <p className="up-lead">
            Veyra checks your sites, ports, names, and hosts itself, and watches Windows services through their agent. A
            check that goes down raises an alert, and its first success resolves it.
          </p>
        </div>
        {mayEdit && (
          <button type="button" className="button primary" onClick={() => setAdding(true)}>
            Add a check
          </button>
        )}
      </header>

      <section className="up-figures" aria-label="Figures">
        {figures.map(({ state, help }) => (
          <article key={state} className={`up-figure ${stateTones[state]}`}>
            <header>
              <h2>{stateLabels[state]}</h2>
              <HelpTip label={stateLabels[state]}>{help}</HelpTip>
            </header>
            <button
              type="button"
              aria-pressed={choices.state === state}
              aria-label={`Show the checks that are ${stateLabels[state].toLowerCase()}`}
              onClick={() => choices.setState(choices.state === state ? null : state)}
            >
              {list ? list[state] : "—"}
            </button>
          </article>
        ))}
      </section>

      <div className="up-filters">
        <input
          type="search"
          className="up-find"
          aria-label="Find a check"
          placeholder="Find a check by name or target"
          value={choices.text}
          onChange={(event) => choices.setText(event.target.value)}
        />
        <div className="up-seg" role="group" aria-label="State">
          {stateChoices.map(([value, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={choices.state === value}
              onClick={() => choices.setState(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p className="up-error" role="alert">
          Could not refresh: {error}
        </p>
      )}

      <section className="up-list" aria-label="Checks">
        <header>
          <h2>Checks</h2>
          <HelpTip label="Checks">
            Each check with its state and since when, its uptime over the time range, and how long its target took to
            answer last. Uptime is the share of the range the check was not down.
          </HelpTip>
        </header>
        {list === null ? (
          <p className="up-empty">Reading the checks…</p>
        ) : list.checks.length === 0 ? (
          <div className="up-empty">
            {filtered ? (
              <p>No check matches.</p>
            ) : (
              <>
                <p>No checks yet. Add a web address, a port, a name, a host to ping, or a Windows service.</p>
                {mayEdit && (
                  <button type="button" className="button" onClick={() => setAdding(true)}>
                    Add the first check
                  </button>
                )}
              </>
            )}
          </div>
        ) : (
          <ul>
            {list.checks.map((check) => (
              <CheckRow key={check.id} check={check} params={params} />
            ))}
          </ul>
        )}
      </section>

      {adding && (
        <CheckEditor
          check={null}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            reload();
          }}
        />
      )}
    </main>
  );
}

/** Props for {@link CheckRow}. */
interface CheckRowProps {
  /** The check. */
  check: UptimeCheck;
  /** The address's parameters, whose time range the link keeps. */
  params: URLSearchParams;
}

/**
 * One check in the list: its state, name, what it checks, since when, its uptime, and its last response time. The
 * whole row opens the check's page, keeping the time range.
 *
 * @param props - The check and the address's parameters.
 * @returns The row.
 */
function CheckRow({ check, params }: CheckRowProps) {
  const certificate = certificateWords(check.certificateExpiresAt);

  return (
    <li className={`up-row ${stateTones[check.state]}`}>
      <Link to={carryTime(checkPath(check.id), params)} className="up-row-link">
        <span className={`up-pill ${stateTones[check.state]}`}>{stateLabels[check.state]}</span>
        <span className="up-row-name">
          <strong>{check.name}</strong>
          <small>
            {kindLabels[check.kind]} · {targetWords(check)}
            <span className="advanced-only"> · {check.environment}</span>
          </small>
        </span>
        <span className="up-row-since">
          {sinceWords(check)}
          {check.state === "down" && check.lastDetail && <small>{check.lastDetail}</small>}
        </span>
        <span className="up-row-figure">
          <small>Uptime</small>
          {uptimeWords(check.uptime)}
        </span>
        <span className="up-row-figure">
          <small>Response</small>
          {msWords(check.lastMs)}
        </span>
        {certificate && (
          <span className={`up-row-figure advanced-only ${certificate.tone}`}>
            <small>Certificate</small>
            {certificate.text}
          </span>
        )}
      </Link>
    </li>
  );
}
