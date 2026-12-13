import { useState } from "react";
import { useSearchParams } from "react-router";

import type { CheckState, UptimeCheck } from "../api/types";
import { useAssistantPage } from "../assistant";
import { useTimeInBar } from "../app/shellContext";
import { rangeOf, withRange } from "../metrics/metricRange";
import { RangePicker } from "../metrics/RangePicker";
import { useMayEdit } from "../session/useMayEdit";
import { useOpenOnlyItem } from "../session/useOpenOnlyItem";
import { carryTime } from "../time/carryTime";
import { HelpTip } from "../ui/HelpTip";
import { ScreenHead } from "../ui/ScreenHead";
import { DataTable, type TableColumn } from "../ui/instruments";
import { ScreenBar } from "../ui/ScreenBar";
import { useViewMode } from "../ui/ViewToggle";
import { CheckEditor } from "./CheckEditor";
import { uptimeAssistant } from "./UptimeScreen.assistant";
import {
  certificateWords,
  checkPath,
  kindLabels,
  msWords,
  parseWatches,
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
 * The uptime checks (ADR 0049): tests Veyra runs against sites, ports, names, and hosts, and the Windows services agents
 * watch. They are tests of things, not another list of the services that send telemetry; each says the service or host
 * it watches (VEY-150). Down checks come first; the figures count each state and narrow the list to it. The search and
 * the state are request parameters, so the server filters. Editors add a check from here, and a service's or host's
 * page opens the editor here already watching it, as `?add=service:shop-web`.
 */
export function UptimeScreen() {
  const [viewMode] = useViewMode();
  const [params, setParams] = useSearchParams();
  const timeInBar = useTimeInBar();
  const choices = useUptimeChoices();
  const { list, error, reload } = useUptimeChecks(choices);
  const mayEdit = useMayEdit("uptime");
  const asked = parseWatches(params.get("add"));
  const [adding, setAdding] = useState(mayEdit && asked !== null);
  const filtered = choices.q !== "" || choices.state !== null;
  // The counts cover every state, so one check is one only when the list holds all there are (VEY-202).
  const all = list ? list.up + list.down + list.waiting + list.paused : 0;
  const [only] = list !== null && !filtered && !adding && all === 1 && list.checks.length === 1 ? list.checks : [];
  useOpenOnlyItem(only ? carryTime(checkPath(only.id), params) : null);
  useAssistantPage(uptimeAssistant, list, null);

  /** Closes the editor, and forgets the address's ask to add one so a reload does not open it again. */
  function closeEditor() {
    setAdding(false);

    if (params.has("add")) {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete("add");

          return next;
        },
        { replace: true },
      );
    }
  }

  return (
    <main className="upt" data-view={viewMode}>
      <ScreenBar trail={[{ label: "Uptime checks" }]} view>
        {!timeInBar && (
          <RangePicker
            value={rangeOf(params)}
            onChange={(next) => setParams((current) => withRange(current, next), { replace: true })}
          />
        )}
      </ScreenBar>
      <ScreenHead
        part="state"
        title="Uptime checks"
        beside={
          <HelpTip label="Uptime checks">
            Veyra calls your web addresses, opens ports, resolves names, and pings hosts, and the Veyra agent on a host
            watches its Windows services. Each check can name the service or host it watches, whose page then shows it.
            A check that goes down raises an alert, and its first success resolves it.
          </HelpTip>
        }
        sentence="Tests Veyra runs from outside, and the agent watches Windows services."
        actions={
          mayEdit && (
            <button type="button" className="button primary" onClick={() => setAdding(true)}>
              Add a check
            </button>
          )
        }
      />

      <section className="up-figures" aria-label="Figures" data-assistant-part="figures">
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

      {error && (
        <p className="up-error" role="alert">
          Could not refresh: {error}
        </p>
      )}

      <section className="up-list" aria-label="Checks" data-assistant-part="list">
        <header>
          <h2>Checks</h2>
          <HelpTip label="Checks">
            Each check with its state and since when, what it checks and watches, its uptime over the time range, and
            how long its target took to answer last. Uptime is the share of the range the check was not down.
          </HelpTip>
        </header>
        <div className="up-filters" data-assistant-part="filters">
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
          <DataTable
            label="Checks"
            columns={viewMode === "advanced" ? [...checkColumns, certificateColumn] : checkColumns}
            rows={list.checks}
            rowKey={(check) => check.id}
            row={(check) => ({ href: carryTime(checkPath(check.id), params), says: "Click to open the check" })}
            rowClass={(check) => `up-tr ${stateTones[check.state]}`}
            sort={null}
          />
        )}
      </section>

      {adding && (
        <CheckEditor
          check={null}
          watches={asked}
          onClose={closeEditor}
          onSaved={() => {
            closeEditor();
            reload();
          }}
        />
      )}
    </main>
  );
}

/** The columns of the checks, in the server's order: down first. A row opens the check. */
const checkColumns: TableColumn<UptimeCheck>[] = [
  {
    key: "check",
    title: "Check",
    sortable: false,
    main: true,
    cell: (check) => (
      <span className="up-row-name">
        <strong>{check.name}</strong>
        <small>
          {kindLabels[check.kind]} · {targetWords(check)}
          {check.watches && check.kind !== "windows-service" && ` · watches ${check.watches.name}`}
          <span className="advanced-only"> · {check.environment}</span>
        </small>
      </span>
    ),
  },
  {
    key: "state",
    title: "State",
    sortable: false,
    cell: (check) => <span className={`up-pill ${stateTones[check.state]}`}>{stateLabels[check.state]}</span>,
  },
  {
    key: "since",
    title: "Since",
    sortable: false,
    priority: 2,
    cell: (check) => (
      <span className="up-row-since">
        {sinceWords(check)}
        {check.state === "down" && check.lastDetail && <small>{check.lastDetail}</small>}
      </span>
    ),
  },
  { key: "uptime", title: "Uptime", sortable: false, align: "end", cell: (check) => uptimeWords(check.uptime) },
  {
    key: "response",
    title: "Response",
    sortable: false,
    align: "end",
    priority: 2,
    cell: (check) => msWords(check.lastMs),
  },
];

/** When a web check's certificate expires: an Advanced column. */
const certificateColumn: TableColumn<UptimeCheck> = {
  key: "certificate",
  title: "Certificate",
  sortable: false,
  align: "end",
  priority: 3,
  cell: (check) => {
    const certificate = certificateWords(check.certificateExpiresAt);

    return certificate ? <span className={`up-cert ${certificate.tone}`}>{certificate.text}</span> : "—";
  },
};
