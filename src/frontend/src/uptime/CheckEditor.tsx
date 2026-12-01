import { type FormEvent, useEffect, useId, useRef, useState } from "react";

import { api, ApiError } from "../api/client";
import type { CheckInput, CheckKind, CheckWatches, UptimeCheck } from "../api/types";
import { useShell } from "../app/shellContext";
import { kindLabels } from "./uptimeWords";
import { type WatchesChoice, WatchesField } from "./WatchesField";

/** Props for {@link CheckEditor}. */
interface CheckEditorProps {
  /** The check to change, or null to add one. */
  check: UptimeCheck | null;
  /**
   * What a new check watches to begin with, as when a service's or host's page asked for one; null or left out for
   * nothing. A check being changed keeps what it watches.
   */
  watches?: CheckWatches | null;
  /**
   * Called after the check was saved.
   *
   * @param saved - The stored check.
   */
  onSaved(saved: UptimeCheck): void;
  /** Called after the check was deleted; only offered for a check that exists. */
  onDeleted?(): void;
  /** Called when the person closes the panel without saving. */
  onClose(): void;
}

/** The kinds in the order the picker offers them. */
const kinds: CheckKind[] = ["http", "tcp", "dns", "ping", "windows-service"];

/** What the target is called, and an example, for each kind. */
const targets: Record<CheckKind, { label: string; placeholder: string; help: string }> = {
  http: {
    label: "Web address",
    placeholder: "https://shop.example.com/health",
    help: "Veyra asks for it with GET and does not follow redirects. Its certificate's expiry is read too.",
  },
  tcp: { label: "Host and port", placeholder: "db-01:5432", help: "Up when a connection opens." },
  dns: { label: "Name", placeholder: "shop.example.com", help: "Resolved by Veyra's server, as its programs would." },
  ping: { label: "Host", placeholder: "10.0.0.1", help: "Up when an ICMP echo comes back." },
  "windows-service": {
    label: "Host",
    placeholder: "win-01",
    help: "The host's name as its Veyra agent reports it. The agent sends the service's changes from its event log.",
  },
};

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/** The per-field reasons of a refused save, as the server words them. */
function fieldErrorsOf(failure: unknown): Record<string, string> {
  if (!(failure instanceof ApiError) || typeof failure.body !== "object" || failure.body === null) {
    return {};
  }

  const errors = (failure.body as { errors?: Record<string, string[] | string> }).errors ?? {};

  return Object.fromEntries(
    Object.entries(errors).map(([field, messages]) => [
      field.charAt(0).toLowerCase() + field.slice(1),
      Array.isArray(messages) ? messages.join(" ") : messages,
    ]),
  );
}

/**
 * The side panel to add or change an uptime check (ADR 0049): what it checks, its name and environment, what counts as
 * up, and how often it runs. A Windows service is watched through its host's agent, so it has no interval. An existing
 * check can be paused, resumed, or deleted here.
 *
 * Escape closes the panel, and focus starts in the first field and returns to where it was when the panel closes.
 */
export function CheckEditor({ check, watches = null, onSaved, onDeleted, onClose }: CheckEditorProps) {
  const titleId = useId();
  const first = useRef<HTMLInputElement>(null);
  const { status } = useShell();
  const [kind, setKind] = useState<CheckKind>(check?.kind ?? "http");
  const [name, setName] = useState(check?.name ?? "");
  const [environment, setEnvironment] = useState(check?.environment ?? status.environment ?? "production");
  const [target, setTarget] = useState(check?.target ?? "");
  const [service, setService] = useState(check?.service ?? "");
  const [expectStatus, setExpectStatus] = useState(check?.expectStatus ?? "200-399");
  const [keyword, setKeyword] = useState(check?.keyword ?? "");
  const [expectAddress, setExpectAddress] = useState(check?.expectAddress ?? "");
  const [every, setEvery] = useState(String(check?.intervalSeconds ?? 60));
  const [limit, setLimit] = useState(String(check?.timeoutSeconds ?? 10));
  const [failures, setFailures] = useState(String(check?.failuresToDown ?? 2));
  const [enabled, setEnabled] = useState(check?.enabled ?? true);
  const [onMap, setOnMap] = useState(check?.onMap ?? false);
  const [watching, setWatching] = useState<WatchesChoice>(() => {
    const start = check ? check.watches : watches;

    return start ? { kind: start.kind, name: start.name } : { kind: "none", name: "" };
  });
  const [environments, setEnvironments] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const listId = useId();

  useEffect(() => {
    const before = document.activeElement;
    first.current?.focus();

    return () => {
      if (before instanceof HTMLElement) {
        before.focus();
      }
    };
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    const controller = new AbortController();

    api
      .homeEnvironments("", controller.signal)
      .then((choices) => setEnvironments(choices.environments.map((one) => one.name)))
      .catch(() => setEnvironments([]));

    return () => controller.abort();
  }, []);

  const windowsService = kind === "windows-service";

  function input(): CheckInput {
    return {
      environment: environment.trim(),
      name: name.trim(),
      kind,
      target: target.trim(),
      service: windowsService ? service.trim() : null,
      expectStatus: kind === "http" ? expectStatus.trim() : null,
      keyword: kind === "http" && keyword.trim() ? keyword.trim() : null,
      expectAddress: kind === "dns" && expectAddress.trim() ? expectAddress.trim() : null,
      intervalSeconds: Number(every),
      timeoutSeconds: Number(limit),
      failuresToDown: windowsService ? 1 : Number(failures),
      enabled,
      onMap,
      watches: windowsService || watching.kind === "none" ? null : { kind: watching.kind, name: watching.name.trim() },
    };
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});

    try {
      onSaved(check ? await api.updateCheck(check.id, input()) : await api.createCheck(input()));
    } catch (failure) {
      setFields(fieldErrorsOf(failure));
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!check) {
      return;
    }

    setBusy(true);
    setError(null);

    try {
      await api.deleteCheck(check.id);
      onDeleted?.();
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  }

  /** A field's reason from the server, tied to its input for screen readers. */
  function reason(field: string) {
    return fields[field] ? (
      <small className="up-field-error" id={`${titleId}-${field}-error`}>
        {fields[field]}
      </small>
    ) : null;
  }

  const described = (field: string) => (fields[field] ? `${titleId}-${field}-error` : undefined);

  return (
    <>
      <div className="up-shade" aria-hidden="true" onClick={onClose} />
      <aside className="up-drawer" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="up-drawer-head">
          <h2 id={titleId}>{check ? `Change ${check.name}` : "Add a check"}</h2>
          <p>
            Veyra runs network checks from its own server. A Windows service is watched by the Veyra agent on its host.
          </p>
        </header>
        <form className="up-form" onSubmit={(event) => void save(event)}>
          <fieldset className="up-kinds">
            <legend>What to check</legend>
            {kinds.map((one) => (
              <label key={one} className={kind === one ? "on" : ""}>
                <input type="radio" name="kind" value={one} checked={kind === one} onChange={() => setKind(one)} />
                {kindLabels[one]}
              </label>
            ))}
          </fieldset>

          <div className="up-field">
            <label htmlFor={`${titleId}-name`}>Name</label>
            <input
              ref={first}
              id={`${titleId}-name`}
              value={name}
              required
              maxLength={100}
              placeholder="Shop"
              aria-describedby={described("name")}
              onChange={(event) => setName(event.target.value)}
            />
            {reason("name")}
          </div>

          <div className="up-field">
            <label htmlFor={`${titleId}-environment`}>Environment</label>
            <input
              id={`${titleId}-environment`}
              value={environment}
              required
              list={listId}
              aria-describedby={described("environment")}
              onChange={(event) => setEnvironment(event.target.value)}
            />
            <datalist id={listId}>
              {environments.map((one) => (
                <option key={one} value={one} />
              ))}
            </datalist>
            {reason("environment")}
          </div>

          <div className="up-field">
            <label htmlFor={`${titleId}-target`}>{targets[kind].label}</label>
            <input
              id={`${titleId}-target`}
              className="up-mono"
              value={target}
              required
              placeholder={targets[kind].placeholder}
              aria-describedby={described("target") ?? `${titleId}-target-help`}
              onChange={(event) => setTarget(event.target.value)}
            />
            {reason("target") ?? <small id={`${titleId}-target-help`}>{targets[kind].help}</small>}
          </div>

          {windowsService && (
            <div className="up-field">
              <label htmlFor={`${titleId}-service`}>Windows service name</label>
              <input
                id={`${titleId}-service`}
                className="up-mono"
                value={service}
                required
                placeholder="Spooler"
                aria-describedby={described("service") ?? `${titleId}-service-help`}
                onChange={(event) => setService(event.target.value)}
              />
              {reason("service") ?? (
                <small id={`${titleId}-service-help`}>
                  Its name or display name, as the Windows Services console lists it, such as Spooler or Print Spooler.
                  It is down as soon as it stops or ends unexpectedly.
                </small>
              )}
            </div>
          )}

          <WatchesField
            windowsService={windowsService}
            host={target}
            value={watching}
            onChange={setWatching}
            environment={environment}
            error={fields.watches ?? null}
          />

          {kind === "http" && (
            <div className="up-pair">
              <div className="up-field">
                <label htmlFor={`${titleId}-status`}>Statuses that count as up</label>
                <input
                  id={`${titleId}-status`}
                  className="up-mono"
                  value={expectStatus}
                  placeholder="200-399"
                  aria-describedby={described("expectStatus")}
                  onChange={(event) => setExpectStatus(event.target.value)}
                />
                {reason("expectStatus")}
              </div>
              <div className="up-field">
                <label htmlFor={`${titleId}-keyword`}>Text the page must hold</label>
                <input
                  id={`${titleId}-keyword`}
                  value={keyword}
                  maxLength={200}
                  placeholder="Optional"
                  aria-describedby={described("keyword")}
                  onChange={(event) => setKeyword(event.target.value)}
                />
                {reason("keyword")}
              </div>
            </div>
          )}

          {kind === "dns" && (
            <div className="up-field">
              <label htmlFor={`${titleId}-address`}>Address it must resolve to</label>
              <input
                id={`${titleId}-address`}
                className="up-mono"
                value={expectAddress}
                placeholder="Optional, such as 203.0.113.10"
                aria-describedby={described("expectAddress")}
                onChange={(event) => setExpectAddress(event.target.value)}
              />
              {reason("expectAddress")}
            </div>
          )}

          {!windowsService && (
            <div className="up-trio">
              <div className="up-field">
                <label htmlFor={`${titleId}-interval`}>Every (s)</label>
                <input
                  id={`${titleId}-interval`}
                  type="number"
                  min={20}
                  max={3600}
                  value={every}
                  aria-describedby={described("intervalSeconds")}
                  onChange={(event) => setEvery(event.target.value)}
                />
                {reason("intervalSeconds")}
              </div>
              <div className="up-field">
                <label htmlFor={`${titleId}-timeout`}>Timeout (s)</label>
                <input
                  id={`${titleId}-timeout`}
                  type="number"
                  min={1}
                  max={60}
                  value={limit}
                  aria-describedby={described("timeoutSeconds")}
                  onChange={(event) => setLimit(event.target.value)}
                />
                {reason("timeoutSeconds")}
              </div>
              <div className="up-field">
                <label htmlFor={`${titleId}-failures`}>Down after</label>
                <input
                  id={`${titleId}-failures`}
                  type="number"
                  min={1}
                  max={10}
                  value={failures}
                  aria-describedby={described("failuresToDown") ?? `${titleId}-failures-help`}
                  onChange={(event) => setFailures(event.target.value)}
                />
                {reason("failuresToDown") ?? <small id={`${titleId}-failures-help`}>failures in a row</small>}
              </div>
            </div>
          )}

          <label className="up-switch">
            <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
            <span>Run this check</span>
            <small>Switched off, it is paused: it keeps its history and raises no alert.</small>
          </label>

          <label className="up-switch">
            <input type="checkbox" checked={onMap} onChange={(event) => setOnMap(event.target.checked)} />
            <span>Show on the topology map</span>
            <small>
              It becomes a block of the map, coloured by its state, joined to the service or host it watches.
            </small>
          </label>

          {error && (
            <p className="up-drawer-error" role="alert">
              {error}
            </p>
          )}

          <div className="up-drawer-actions">
            {check && onDeleted && (
              <div className="up-delete">
                {confirmDelete ? (
                  <>
                    <span>Delete it with its history?</span>
                    <button type="button" className="button danger small" disabled={busy} onClick={() => void remove()}>
                      Delete
                    </button>
                    <button type="button" className="button quiet small" onClick={() => setConfirmDelete(false)}>
                      Keep
                    </button>
                  </>
                ) : (
                  <button type="button" className="button quiet small" onClick={() => setConfirmDelete(true)}>
                    Delete…
                  </button>
                )}
              </div>
            )}
            <button type="button" className="button quiet" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="button primary" disabled={busy}>
              {check ? "Save" : "Add the check"}
            </button>
          </div>
        </form>
      </aside>
    </>
  );
}
