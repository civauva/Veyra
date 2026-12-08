import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";

import { serverName } from "../alerts/ruleWords";
import { api } from "../api/client";
import type { Agent, DisplayNameKind, PostgresServer, SqlServer } from "../api/types";
import { PostgresServerPanel } from "../settings/PostgresServerPanel";
import { SqlServerPanel } from "../settings/SqlServerPanel";
import { FactIcon, type FactIconName } from "./FactIcon";
import type { ThingRef } from "./thingId";
import { useDisplayNames } from "./useDisplayNames";
import "./thingEditSheet.css";

/** The tabs of the sheet, as `?edit=` names them. */
export type EditTab = "name" | "connection";

/** A thing that takes a display name, as its id names it. */
export interface EditableThing extends ThingRef {
  /** Its kind, one that takes a display name. */
  kind: DisplayNameKind;
}

/** Props for {@link ThingEditSheet}. */
interface ThingEditSheetProps {
  /** The thing being edited. */
  thing: EditableThing;
  /** The tab open. */
  tab: EditTab;
  /** Opens another tab. */
  onTab: (tab: EditTab) => void;
  /** Closes the sheet. */
  onClose: () => void;
}

/** What each kind is called in the sheet's eyebrow. */
const kindWords: Record<DisplayNameKind, string> = {
  service: "Service",
  host: "Host",
  database: "Database server",
  container: "Container",
};

/** The picture of each kind in the sheet's head. */
const kindIcons: Record<DisplayNameKind, FactIconName> = {
  service: "layers",
  host: "server",
  database: "database",
  container: "box",
};

/** Where a definition of a thing lives outside the sheet. */
interface Elsewhere {
  /** What it is. */
  label: string;
  /** What is set there. */
  detail: string;
  /** Where it is. */
  to: string;
  /** Its picture. */
  icon: FactIconName;
}

/** The engine of a database server, when the sheet edits its connection itself. */
function engineOf(thing: EditableThing): "sqlserver" | "postgres" | null {
  if (thing.kind !== "database") {
    return null;
  }

  const engine = thing.name.split(" ")[0];

  return engine === "microsoft.sql_server" ? "sqlserver" : engine === "postgresql" ? "postgres" : null;
}

/** The definitions of a thing kept on Settings, each a link there (ADR 0072). */
function elsewhereOf(thing: EditableThing): Elsewhere[] {
  const map: Elsewhere = {
    label: "On the map",
    detail: "Its group, and the blocks that are the same as it",
    to: "/settings?section=Topology",
    icon: "link",
  };

  switch (thing.kind) {
    case "service":
      return [
        {
          label: "Code",
          detail: "The repository its stack frames are read from",
          to: "/settings?section=Code",
          icon: "code",
        },
        {
          label: "Browser app",
          detail: "The send-only key and sites of its pages in browsers",
          to: "/settings?section=Browser",
          icon: "globe",
        },
        map,
      ];
    case "host":
      return [
        {
          label: "Agent",
          detail: "The agent on it, and what it watches",
          to: "/settings?section=Agents",
          icon: "settings",
        },
        map,
      ];
    case "database":
      return [
        {
          label: "Monitoring",
          detail: "Its modules, intervals and agent",
          to: "/settings?section=Databases",
          icon: "settings",
        },
        map,
      ];
    case "container":
      return [map];
  }
}

/** The thing's own name, the way people say it. */
function labelOf(thing: EditableThing): string {
  return thing.kind === "database" ? serverName(thing.name) : thing.name;
}

/**
 * The sheet over a thing's page in which an Admin edits its definitions (ADR 0072): its display name, for a database
 * server its connection, and links to the rest on Settings. The page stays behind it, blurred, and the tab is in the
 * address (`?edit=`), so Back closes it.
 *
 * @param props - The thing, the open tab, and how to change tab and close.
 * @returns The sheet, drawn over the page.
 */
export function ThingEditSheet({ thing, tab, onTab, onClose }: ThingEditSheetProps) {
  const titleId = useId();
  const sheet = useRef<HTMLElement>(null);
  const names = useDisplayNames();
  const shown = names.nameOf(thing.kind, thing.name);
  const engine = engineOf(thing);
  const tabs: { id: EditTab; label: string }[] = [
    { id: "name", label: "Name" },
    ...(engine ? [{ id: "connection" as const, label: "Connection" }] : []),
  ];
  const open = tabs.some((one) => one.id === tab) ? tab : "name";

  // Escape closes the sheet, wherever the focus is in it.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // The page behind does not scroll while the sheet is over it.
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = before;
    };
  }, []);

  /** The arrow keys move between tabs, as in any tab list. */
  function onTabKey(event: ReactKeyboardEvent) {
    const index = tabs.findIndex((one) => one.id === open);
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;

    if (step !== 0) {
      event.preventDefault();
      const next = tabs[(index + step + tabs.length) % tabs.length];

      if (next) {
        onTab(next.id);
        sheet.current?.querySelector<HTMLElement>(`#${CSS.escape(`${titleId}-${next.id}`)}`)?.focus();
      }
    }
  }

  return createPortal(
    <>
      <div className="thing-sheet-shade" aria-hidden="true" onClick={onClose} />
      <aside ref={sheet} className="thing-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="thing-sheet-head">
          <span className="thing-sheet-icon" aria-hidden="true">
            <FactIcon name={kindIcons[thing.kind]} size={22} />
          </span>
          <div className="thing-sheet-titles">
            <span className="thing-sheet-eyebrow">
              {kindWords[thing.kind]}
              {thing.environment && ` · ${thing.environment}`}
            </span>
            <h2 id={titleId}>Edit {shown ?? labelOf(thing)}</h2>
          </div>
          <button type="button" className="thing-sheet-close" aria-label="Close" onClick={onClose}>
            <FactIcon name="close" size={16} />
          </button>
        </header>

        {tabs.length > 1 && (
          <div className="thing-sheet-tabs" role="tablist" aria-label="What to edit" onKeyDown={onTabKey}>
            {tabs.map((one) => (
              <button
                key={one.id}
                id={`${titleId}-${one.id}`}
                type="button"
                role="tab"
                aria-selected={one.id === open}
                tabIndex={one.id === open ? 0 : -1}
                className={one.id === open ? "on" : undefined}
                onClick={() => onTab(one.id)}
              >
                {one.label}
              </button>
            ))}
          </div>
        )}

        {open === "name" ? (
          // Keyed by the name, so a sheet opened from the address before the names are read starts over once they are.
          <NameTab key={shown ?? ""} thing={thing} shown={shown} labelledBy={`${titleId}-name`} onDone={onClose} />
        ) : (
          <div className="thing-sheet-panel" role="tabpanel" aria-labelledby={`${titleId}-connection`}>
            {engine && <ConnectionTab thing={thing} engine={engine} onClose={onClose} />}
          </div>
        )}
      </aside>
    </>,
    document.body,
  );
}

/** Props for {@link NameTab}. */
interface NameTabProps {
  /** The thing. */
  thing: EditableThing;
  /** Its display name now, or null. */
  shown: string | null;
  /** The tab that names the panel. */
  labelledBy: string;
  /** Closes the sheet after a save. */
  onDone: () => void;
}

/** The Name tab: the display name, the name in telemetry it labels, and where the rest is defined. */
function NameTab({ thing, shown, labelledBy, onDone }: NameTabProps) {
  const names = useDisplayNames();
  const field = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const [value, setValue] = useState(shown ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = value.trim() !== (shown ?? "");

  useEffect(() => {
    field.current?.focus();
  }, []);

  // Ctrl S (Cmd S) saves, as the footer says.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        form.current?.requestSubmit();
      }
    }

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();

    if (!changed) {
      onDone();

      return;
    }

    setBusy(true);
    setError(null);

    try {
      await names.setName(thing.kind, thing.name, value.trim() || null);
      onDone();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      ref={form}
      className="thing-sheet-panel thing-sheet-form"
      role="tabpanel"
      aria-labelledby={labelledBy}
      onSubmit={(event) => void save(event)}
    >
      <div className="thing-sheet-body">
        <label className="thing-sheet-field">
          <span>
            Display name
            {changed && <em className="thing-sheet-changed">changed</em>}
          </span>
          <input
            ref={field}
            value={value}
            maxLength={100}
            placeholder={labelOf(thing)}
            onChange={(event) => setValue(event.target.value)}
          />
          <small>
            What people see on its page, in lists, on the map and in the sidebar. Leave it empty to show its own name.
          </small>
        </label>

        <div className="thing-sheet-field">
          <span>Name in telemetry</span>
          <code className="thing-sheet-identity">{thing.name}</code>
          <small>
            Its identity: telemetry, alerts and history are filed under it, so it never changes here. Change it where
            the thing is configured, and it starts as a new thing.
          </small>
        </div>

        {error && (
          <p className="thing-sheet-error" role="alert">
            {error}
          </p>
        )}

        <section className="thing-sheet-elsewhere" aria-label="Defined on Settings">
          <h3>Defined on Settings</h3>
          <ul>
            {elsewhereOf(thing).map((one) => (
              <li key={one.label}>
                <Link to={one.to}>
                  <span className="thing-sheet-elsewhere-icon" aria-hidden="true">
                    <FactIcon name={one.icon} size={16} />
                  </span>
                  <span>
                    <strong>{one.label}</strong>
                    <small>{one.detail}</small>
                  </span>
                  <span className="thing-sheet-arrow" aria-hidden="true">
                    →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <footer className="thing-sheet-foot">
        <button type="button" className="button quiet" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="button primary" disabled={busy}>
          Save changes
        </button>
        <kbd className="thing-sheet-key">Ctrl S</kbd>
      </footer>
    </form>
  );
}

/** What the Connection tab reads before it draws the server's form. */
type Loaded =
  | { state: "loading" }
  | { state: "failed"; message: string }
  | { state: "missing" }
  | { state: "sqlserver"; server: SqlServer; agents: Agent[] }
  | { state: "postgres"; server: PostgresServer; agents: Agent[] };

/** Props for {@link ConnectionTab}. */
interface ConnectionTabProps {
  /** The database server. */
  thing: EditableThing;
  /** Its engine. */
  engine: "sqlserver" | "postgres";
  /** Closes the sheet. */
  onClose: () => void;
}

/**
 * The Connection tab of a database server: the form Settings → Databases changes it with, found by the server's name.
 * A server that sends telemetry without being added on Settings has no connection to change.
 */
function ConnectionTab({ thing, engine, onClose }: ConnectionTabProps) {
  const server = thing.name.split(" ").slice(1).join(" ");
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });

  useEffect(() => {
    const abort = new AbortController();

    const read =
      engine === "sqlserver"
        ? Promise.all([api.sqlServers(abort.signal), api.agents(abort.signal)]).then(([servers, agents]): Loaded => {
            const found = servers.find((one) => one.name === server);

            return found ? { state: "sqlserver", server: found, agents } : { state: "missing" };
          })
        : Promise.all([api.postgresServers(abort.signal), api.agents(abort.signal)]).then(
            ([servers, agents]): Loaded => {
              const found = servers.find((one) => one.name === server);

              return found ? { state: "postgres", server: found, agents } : { state: "missing" };
            },
          );

    read.then(setLoaded, (failure: unknown) => {
      if (!abort.signal.aborted) {
        setLoaded({ state: "failed", message: failure instanceof Error ? failure.message : String(failure) });
      }
    });

    return () => abort.abort();
  }, [engine, server]);

  switch (loaded.state) {
    case "loading":
      return <p className="thing-sheet-note">Reading its connection…</p>;
    case "failed":
      return (
        <p className="thing-sheet-error" role="alert">
          {loaded.message}
        </p>
      );
    case "missing":
      return (
        <p className="thing-sheet-note">
          {server} sends telemetry, but it was not added on Settings, so Veyra keeps no connection for it.{" "}
          <Link to="/settings?section=Databases">Add it on Settings → Databases</Link>.
        </p>
      );
    case "sqlserver":
      return (
        <SqlServerPanel
          server={loaded.server}
          agents={loaded.agents}
          onClose={onClose}
          onSaved={() => undefined}
          inSheet
        />
      );
    case "postgres":
      return (
        <PostgresServerPanel
          server={loaded.server}
          agents={loaded.agents}
          onClose={onClose}
          onSaved={() => undefined}
          inSheet
        />
      );
  }
}
