import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { api, ApiError } from "../api/client";
import type { TopologyMapAdded, TopologyMapDocument, TopologyMapSummary } from "../api/types";
import { useMayEdit } from "../session/useMayEdit";
import { carryTime } from "../time/carryTime";
import type { TopologyPick } from "../topology/TopologyMap";
import { HelpTip } from "../ui/HelpTip";
import { additionFor, pickedWith, type Reach } from "./addition";

/** Props for {@link AddToTopology}. */
export interface AddToTopologyProps {
  /** The block or group selected on the dependency map. */
  pick: TopologyPick;
}

/** The choice in the map field that makes a new map. */
const newMap = "+new";

/**
 * Add to topology (ADR 0078): the selected block or group, and the neighbours asked for, added to a topology map as
 * blocks linked to these, with the lines between them. The topology map is never changed by itself; this is how it
 * grows from what Veyra sees. Offered only to people whose teams may edit topology maps; the dependency map itself only needs View.
 *
 * @param props - The pick.
 * @returns The button, the sheet it opens, or nothing for people who may not edit.
 */
export function AddToTopology({ pick }: AddToTopologyProps) {
  const may = useMayEdit("topology-maps");
  const [open, setOpen] = useState(false);

  if (!may) {
    return null;
  }

  if (!open) {
    return (
      <button type="button" className="button dm-add-open" onClick={() => setOpen(true)}>
        + Add to topology
      </button>
    );
  }

  return <AddSheet pick={pick} onClose={() => setOpen(false)} />;
}

/** Props for {@link AddSheet}. */
interface AddSheetProps {
  /** The block or group selected. */
  pick: TopologyPick;
  /** Closes the sheet. */
  onClose: () => void;
}

/** The sheet: which map, which neighbours, which zone, and what it came to. */
function AddSheet({ pick, onClose }: AddSheetProps) {
  const [params] = useSearchParams();
  const [maps, setMaps] = useState<TopologyMapSummary[] | null>(null);
  const [chosen, setChosen] = useState("");
  const [name, setName] = useState("");
  // The map read, with the choice it was read for, so a new choice shows nothing until its own map arrives.
  const [loaded, setLoaded] = useState<{ id: string; map: TopologyMapDocument } | null>(null);
  const [reach, setReach] = useState<Reach>({ calls: true, callers: false });
  const [zone, setZone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ added: TopologyMapAdded; id: string } | null>(null);
  const [reads, setReads] = useState(0);
  const picked = useMemo(() => pickedWith(pick.map, pick.ids, reach), [pick, reach]);

  useEffect(() => {
    const abort = new AbortController();

    api
      .topologyMaps(abort.signal)
      .then((list) => {
        setMaps(list);
        setChosen((current) => current || (list[0]?.id ?? newMap));
      })
      .catch((cause: unknown) => {
        if (!abort.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "The topology maps could not be read.");
        }
      });

    return () => abort.abort();
  }, []);

  // The chosen map's zones and version, read again after a refused add.
  useEffect(() => {
    if (!chosen || chosen === newMap) {
      return;
    }

    const abort = new AbortController();

    api
      .topologyMap(chosen, new URLSearchParams(), abort.signal)
      .then((view) => setLoaded({ id: chosen, map: view.map }))
      .catch((cause: unknown) => {
        if (!abort.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "The topology map could not be read.");
        }
      });

    return () => abort.abort();
  }, [chosen, reads]);

  const target = loaded?.id === chosen ? loaded.map : null;
  const already = target ? picked.blocks.filter((id) => target.blocks.some((block) => block.link === id)).length : 0;
  const ready = chosen === newMap ? name.trim().length > 0 : target !== null;

  const add = async () => {
    setBusy(true);
    setError(null);

    try {
      const map = chosen === newMap ? await api.createTopologyMap(name.trim()) : target;

      if (!map) {
        return;
      }

      const added = await api.addToTopologyMap(map.id, additionFor(map, pick.map, picked, zone || null));
      setDone({ added, id: map.id });
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409 && chosen !== newMap) {
        setError("The map changed since it was read. It has been read again; add once more.");
        setReads((count) => count + 1);
      } else if (cause instanceof ApiError && cause.status === 409) {
        setError("A topology map has that name already. Choose it, or give another name.");
      } else if (cause instanceof ApiError && cause.status === 403) {
        setError("Your teams may not edit the Topology area.");
      } else {
        setError(cause instanceof Error ? cause.message : "The blocks could not be added.");
      }
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    const { added } = done;

    return (
      <section className="dm-add" aria-label="Add to topology" role="status">
        <p>
          <b>
            Added {added.blocks} {added.blocks === 1 ? "block" : "blocks"} and {added.lines}{" "}
            {added.lines === 1 ? "line" : "lines"} to {added.map.name}.
          </b>
          {added.already > 0 && <> {added.already} were on it already.</>}
        </p>
        <div className="dm-add-acts">
          <Link className="button primary" to={carryTime(`/topology/${encodeURIComponent(done.id)}`, params)}>
            Open {added.map.name} →
          </Link>
          <button type="button" className="button" onClick={onClose}>
            Done
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="dm-add" aria-labelledby="dm-add-title" data-assistant-part="add">
      <header className="dm-add-head">
        <h3 id="dm-add-title">Add to topology</h3>
        <HelpTip label="adding to a topology map">
          Adds {pick.name} to a topology map as blocks linked to these, so they show their health there, with the lines
          between them. A topology map never changes by itself: what you add here stays until someone moves or removes
          it.
        </HelpTip>
      </header>

      <label className="dm-add-field">
        <span>Map</span>
        <select value={chosen} onChange={(event) => setChosen(event.target.value)} disabled={maps === null}>
          {(maps ?? []).map((one) => (
            <option key={one.id} value={one.id}>
              {one.name}
            </option>
          ))}
          <option value={newMap}>New map…</option>
        </select>
      </label>
      {chosen === newMap && (
        <label className="dm-add-field">
          <span>Name</span>
          <input
            value={name}
            maxLength={200}
            placeholder="Production platform"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
      )}

      <fieldset className="dm-add-reach">
        <legend>With</legend>
        <label>
          <input
            type="checkbox"
            checked={reach.calls}
            onChange={(event) => setReach({ ...reach, calls: event.target.checked })}
          />
          What it calls
        </label>
        <label>
          <input
            type="checkbox"
            checked={reach.callers}
            onChange={(event) => setReach({ ...reach, callers: event.target.checked })}
          />
          What calls it
        </label>
      </fieldset>

      {target && target.zones.length > 0 && (
        <label className="dm-add-field">
          <span>Zone</span>
          <select value={zone} onChange={(event) => setZone(event.target.value)}>
            <option value="">No zone</option>
            {target.zones.map((one) => (
              <option key={one.id} value={one.id}>
                {one.name}
              </option>
            ))}
          </select>
        </label>
      )}

      <p className="dm-add-sum">
        {picked.blocks.length} {picked.blocks.length === 1 ? "block" : "blocks"} and {picked.lines.length}{" "}
        {picked.lines.length === 1 ? "line" : "lines"}
        {already > 0 && <>; {already} on the map already</>}.
      </p>
      {error && (
        <p className="dm-add-error" role="alert">
          {error}
        </p>
      )}
      <div className="dm-add-acts">
        <button type="button" className="button primary" disabled={!ready || busy} onClick={() => void add()}>
          {busy ? "Adding…" : "Add"}
        </button>
        <button type="button" className="button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </section>
  );
}
