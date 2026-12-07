import { useCallback, useEffect, useId, useState, type FormEvent } from "react";

import { api } from "../api/client";
import type { LogIndexedProperties, LogIndexedProperty, LogPropertyKind } from "../api/types";
import { useAdminOnly } from "../session/useAdminOnly";
import { HelpTip } from "../ui/HelpTip";
import { useViewMode } from "../ui/ViewToggle";
import { StateChip } from "./StateChip";

/** The icon of an indexed property: the lines of an index, sorted, with a pointer into them. */
function IndexIcon() {
  return (
    <svg
      width={20}
      height={20}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      <path d="M4 6h10 M4 12h7 M4 18h12 M18 4v16 M15.5 17.5 18 20l2.5-2.5" />
    </svg>
  );
}

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/** What each kind of index serves, as the form and the cards say it. */
const kinds: Record<LogPropertyKind, { label: string; serves: string }> = {
  Text: { label: "Text", serves: "equality, lists, prefixes such as pay*, and comparisons with text" },
  Number: { label: "Number", serves: "comparisons with a number, such as Elapsed>2000" },
};

/** A change that asks first, on one property's card. */
interface Confirming {
  /** The property. */
  name: string;
  /** What would be done. */
  action: "unpin" | "forbid";
}

/**
 * A size on disk in the largest unit that keeps it above one.
 *
 * @param bytes - The size.
 * @returns Such as "12.4 MB".
 */
export function formatBytes(bytes: number): string {
  const units = ["bytes", "kB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;

  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }

  return unit === 0 ? `${bytes} bytes` : `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

/** "1 query" or "412 queries". */
function queriesText(count: number): string {
  return `${count.toLocaleString("en")} ${count === 1 ? "query" : "queries"}`;
}

/**
 * Settings → Logs (ADR 0063): the log attributes Veyra indexes because queries compare them or match them by a
 * prefix, so those queries stay fast over any range. It reads out the choice: each indexed property, chosen
 * automatically or pinned by an Admin, how far its index is built and the room it takes. Advanced adds why each was
 * chosen, the properties waiting for room, and the forbidden ones. Admins pin, unpin, forbid, and allow; anyone else
 * who opens Settings reads it.
 *
 * @returns The page's content, inside the Settings screen.
 */
export function LogProperties() {
  const nameId = useId();
  const kindId = useId();
  const forbidId = useId();
  const [listed, setListed] = useState<LogIndexedProperties | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<LogPropertyKind>("Text");
  const [forbidName, setForbidName] = useState("");
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { mayChange } = useAdminOnly();
  const [mode] = useViewMode();

  const load = useCallback(
    () =>
      api
        .logProperties()
        .then((properties) => {
          setListed(properties);
          setError(null);
        })
        .catch((failure: unknown) => setError(messageOf(failure))),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  /** Runs a change, then reads the choice again; a failure is shown above the cards. */
  async function change(run: () => Promise<unknown>) {
    setBusy(true);

    try {
      await run();
      setConfirming(null);
      await load();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  function pin(event: FormEvent) {
    event.preventDefault();
    void change(async () => {
      await api.pinLogProperty(name.trim(), kind);
      setName("");
    });
  }

  function forbid(event: FormEvent) {
    event.preventDefault();
    void change(async () => {
      await api.forbidLogProperty(forbidName.trim());
      setForbidName("");
    });
  }

  const items = listed?.items ?? [];
  const candidates = listed?.candidates ?? [];
  const forbidden = listed?.forbidden ?? [];
  const off = listed !== null && listed.budget === 0;

  return (
    <div className="monitor" data-view={mode}>
      <div className="monitor-bar">
        <div className="monitor-kinds">
          <span className="monitor-kind on">
            Indexed properties{" "}
            <small>{listed ? `${items.length} of ${Math.max(listed.budget, items.length)}` : "…"}</small>
          </span>
          <HelpTip label="Indexed properties">
            A log query that compares a property, such as Elapsed&gt;2000, or matches it by a prefix, such as
            Tenant:ac*, tests every line its other terms find, and is refused when that is too many. Veyra indexes such
            a property once queries ask for it on 2 days of a week, or 3 are refused in one day, up to the budget set
            under Settings → Data → Logs; its own index then finds the lines over any range. Each day of logs gets the
            index in the background, newest day first. A property not searched for 30 days is dropped. Each index slows
            every write: in the benchmark, about 5 to 10% each. Admins pin a property to keep it indexed, or forbid one,
            such as personal data, so it never is.
          </HelpTip>
        </div>
      </div>

      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}

      {listed && (
        <p className="monitor-why">
          {off
            ? "Automatic indexing is off: only pinned properties are indexed. Set a budget under Settings → Data → Logs."
            : `Veyra indexes up to ${listed.budget} properties that your queries compare or match by a prefix; pinned ones count first.`}
        </p>
      )}

      {listed && items.length === 0 && (
        <div className="monitor-card monitor-empty">
          <b>No property indexed yet</b>
          <p>
            Veyra indexes a property once queries compare it on 2 days of a week, or 3 are refused in one day. Until
            then, comparisons and prefixes on it are tested line by line.
          </p>
        </div>
      )}

      {items.map((property) => (
        <PropertyCard
          key={property.name}
          property={property}
          mayChange={mayChange}
          busy={busy}
          confirming={confirming?.name === property.name ? confirming.action : null}
          onAsk={(action) => setConfirming({ name: property.name, action })}
          onCancel={() => setConfirming(null)}
          onPin={() => void change(() => api.pinLogProperty(property.name, property.kind))}
          onUnpin={() => void change(() => api.unpinLogProperty(property.name))}
          onForbid={() => void change(() => api.forbidLogProperty(property.name))}
        />
      ))}

      {listed && (
        <section className="monitor-card advanced-only" aria-label="Next in line">
          <b>Next in line</b>
          <p className="monitor-why">Properties queries asked for that are not indexed, best first.</p>
          {candidates.length === 0 ? (
            <p className="monitor-meta">No query has asked for another property this week.</p>
          ) : (
            <ul className="log-property-list">
              {candidates.map((candidate) => (
                <li key={candidate.name}>
                  <code>{candidate.name}</code>
                  <span className="monitor-meta">
                    {kinds[candidate.kind].label} · {candidate.daysUsed} of 7 days · {queriesText(candidate.queries)}
                    {candidate.mostRefusals > 0 && ` · ${candidate.mostRefusals} refused in a day`} ·{" "}
                    {candidate.qualifies ? "qualifies, waits for room" : "qualifies on 2 days"}
                  </span>
                  {mayChange && (
                    <button
                      type="button"
                      className="button small quiet"
                      disabled={busy}
                      aria-label={`Pin ${candidate.name}`}
                      onClick={() => void change(() => api.pinLogProperty(candidate.name, candidate.kind))}
                    >
                      Pin
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {listed && (
        <section className="monitor-card advanced-only" aria-label="Forbidden">
          <b>Forbidden</b>
          <p className="monitor-why">Never indexed, such as a property that holds personal data.</p>
          {forbidden.length === 0 ? (
            <p className="monitor-meta">No property is forbidden.</p>
          ) : (
            <ul className="log-property-list">
              {forbidden.map((property) => (
                <li key={property.name}>
                  <code>{property.name}</code>
                  <span className="monitor-meta">
                    by {property.by} on {new Date(property.at).toLocaleDateString("en", { dateStyle: "medium" })}
                  </span>
                  {mayChange && (
                    <button
                      type="button"
                      className="button small quiet"
                      disabled={busy}
                      aria-label={`Allow ${property.name}`}
                      onClick={() => void change(() => api.allowLogProperty(property.name))}
                    >
                      Allow
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {mayChange && (
            <form className="log-property-add" onSubmit={forbid}>
              <label className="monitor-field" htmlFor={forbidId}>
                <span>Forbid a property</span>
                <input
                  id={forbidId}
                  value={forbidName}
                  required
                  maxLength={100}
                  pattern="[A-Za-z0-9._/@\-]+"
                  placeholder="user.email"
                  onChange={(event) => setForbidName(event.target.value)}
                />
              </label>
              <button type="submit" className="button" disabled={busy}>
                Forbid it
              </button>
            </form>
          )}
        </section>
      )}

      {mayChange && listed && (
        <form className="monitor-card log-property-add advanced-only" onSubmit={pin}>
          <label className="monitor-field" htmlFor={nameId}>
            <span>Property</span>
            <input
              id={nameId}
              value={name}
              required
              maxLength={100}
              pattern="[A-Za-z0-9._/@\-]+"
              placeholder="Elapsed"
              onChange={(event) => setName(event.target.value)}
            />
            <small>The attribute&apos;s key, as the lines carry it</small>
          </label>
          <label className="monitor-field" htmlFor={kindId}>
            <span>Indexed as</span>
            <select id={kindId} value={kind} onChange={(event) => setKind(event.target.value as LogPropertyKind)}>
              {(Object.keys(kinds) as LogPropertyKind[]).map((option) => (
                <option key={option} value={option}>
                  {kinds[option].label}
                </option>
              ))}
            </select>
            <small>Serves {kinds[kind].serves}</small>
          </label>
          <button type="submit" className="button primary" disabled={busy}>
            Pin it
          </button>
          <p className="monitor-why">A pinned property is always indexed and counts first in the budget.</p>
        </form>
      )}
    </div>
  );
}

/** Props for {@link PropertyCard}. */
interface PropertyCardProps {
  /** The indexed property. */
  property: LogIndexedProperty;
  /** Whether the person may change it: Admins only. */
  mayChange: boolean;
  /** Whether a change is running. */
  busy: boolean;
  /** The change it asks about, or null. */
  confirming: Confirming["action"] | null;
  /** Asks before unpinning or forbidding. */
  onAsk: (action: Confirming["action"]) => void;
  /** Keeps it as it is. */
  onCancel: () => void;
  /** Pins a property Veyra chose. */
  onPin: () => void;
  /** Unpins it. */
  onUnpin: () => void;
  /** Forbids it. */
  onForbid: () => void;
}

/** One indexed property: how it was chosen, how far its index is built, and why, with an Admin's changes. */
function PropertyCard({
  property,
  mayChange,
  busy,
  confirming,
  onAsk,
  onCancel,
  onPin,
  onUnpin,
  onForbid,
}: PropertyCardProps) {
  const building = property.daysIndexed < property.days;

  return (
    <article className="monitor-card monitor-server" aria-label={property.name}>
      <span className="monitor-icon">
        <IndexIcon />
      </span>
      <div className="monitor-main">
        <b>
          {property.name}{" "}
          {property.pinned ? <StateChip label="Pinned" tone="wait" /> : <StateChip label="Automatic" tone="ok" />}
        </b>
        <span className="monitor-meta">
          {kinds[property.kind].label} · serves {kinds[property.kind].serves}
        </span>
        <span className="monitor-why">
          {building
            ? `Building: ${property.daysIndexed} of ${property.days} days indexed, newest first`
            : `Indexed on all ${property.days} days`}{" "}
          · {formatBytes(property.bytes)} on disk
        </span>
        <span className="monitor-why advanced-only">
          {property.pinned
            ? `Pinned by ${property.addedBy}. Used on ${property.daysUsed} of the last 7 days, in ${queriesText(property.queries)}.`
            : property.reason}
        </span>
      </div>
      {mayChange && (
        <div className="monitor-actions">
          {confirming ? (
            <>
              <button
                type="button"
                className="button small danger"
                disabled={busy}
                onClick={confirming === "unpin" ? onUnpin : onForbid}
              >
                {confirming === "unpin" ? `Unpin ${property.name}` : `Stop and forbid ${property.name}`}
              </button>
              <button type="button" className="button small quiet" onClick={onCancel}>
                Keep
              </button>
            </>
          ) : (
            <>
              {property.pinned ? (
                <button type="button" className="button small quiet" disabled={busy} onClick={() => onAsk("unpin")}>
                  Unpin
                </button>
              ) : (
                <button type="button" className="button small quiet" disabled={busy} onClick={onPin}>
                  Pin
                </button>
              )}
              <button type="button" className="button small quiet" disabled={busy} onClick={() => onAsk("forbid")}>
                Forbid
              </button>
            </>
          )}
        </div>
      )}
    </article>
  );
}
