import { useCallback, useEffect, useMemo, useState } from "react";

import { api, ApiError } from "../api/client";
import type {
  TopologyCatalog,
  TopologyCriticality,
  TopologyDeclaredEdge,
  TopologyEdgeKind,
  TopologyNode,
} from "../api/types";
import { useAdminOnly } from "../session/useAdminOnly";
import {
  changeSystem,
  criticalities,
  declaredKinds,
  emptyCatalog,
  externalId,
  newSystemId,
  parseNodeId,
  putEdge,
  removeEdge,
  removeSystem,
  sameEdge,
  setNode,
} from "../topology/topologyCatalog";
import { HelpTip } from "../ui/HelpTip";
import { BusyBox } from "../ui/BusyBox";
import "./topologySettings.css";

/** The tables of the page. */
type Part = "systems" | "connections" | "blocks" | "hidden";

/** The tables in the order the page shows them, with their names. */
const parts: { value: Part; label: string }[] = [
  { value: "systems", label: "Systems" },
  { value: "connections", label: "Connections" },
  { value: "blocks", label: "Blocks" },
  { value: "hidden", label: "Hidden" },
];

/** How far back the blocks to choose from are read: as long as the calls are kept (ADR 0043). */
const blocksWindowMs = 7 * 86_400_000;

/** The message of anything thrown. */
function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure);
}

/** A block's name for a person: its name, and its environment when it has one. */
function blockName(id: string, names: Map<string, string>): string {
  const known = names.get(id);
  const { environment, name } = parseNodeId(id);

  return environment ? `${known ?? name} · ${environment}` : (known ?? name);
}

/** Whether two catalogs hold the same rows, so Save knows there is a change. */
function sameCatalog(one: TopologyCatalog, other: TopologyCatalog): boolean {
  const rows = (catalog: TopologyCatalog) =>
    JSON.stringify({ systems: catalog.systems, nodes: catalog.nodes, edges: catalog.edges });

  return rows(one) === rows(other);
}

/**
 * Settings → Topology (ADR 0046): the whole topology catalog in tables, for the keyboard and a phone as much as for a
 * mouse. Systems group blocks, and decide what a team may see (ADR 0047); connections are the dependencies telemetry
 * cannot see; blocks carry their system, criticality, pin, and whether they are hidden. Only Admins change it; anyone
 * else who opens Settings reads it. A search asks the server for the rows that match. Changes stay in a draft until
 * Save, which sends the version the page read: when someone saved since, from here or from the map, Save is refused
 * and says who, so neither overwrites the other.
 *
 * @returns The page's content, inside the Settings screen.
 */
export function TopologySettings() {
  const { mayChange } = useAdminOnly();
  const [saved, setSaved] = useState<TopologyCatalog | null>(null);
  const [draft, setDraft] = useState<TopologyCatalog>(emptyCatalog);
  const [blocks, setBlocks] = useState<TopologyNode[]>([]);
  const [part, setPart] = useState<Part>("systems");
  const [search, setSearch] = useState("");
  // What the server found for a search, with the words it was asked for, so an older answer is never shown.
  const [answer, setAnswer] = useState<{ words: string; catalog: TopologyCatalog } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback((signal?: AbortSignal) => {
    api
      .topologyCatalog(signal)
      .then((catalog) => {
        setError(null);
        setStale(false);
        setSaved(catalog);
        setDraft(catalog);
      })
      .catch((failure: unknown) => {
        if (!signal?.aborted) {
          setError(messageOf(failure));
        }
      });

    const to = new Date();
    const params = new URLSearchParams({
      from: new Date(to.getTime() - blocksWindowMs).toISOString(),
      to: to.toISOString(),
    });
    api
      .topology(params, signal)
      .then((map) => setBlocks(map.nodes))
      .catch(() => {
        // Without the map, blocks are named from their IDs.
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);

    return () => controller.abort();
  }, [load]);

  // The search runs on the server; the page shows the draft's rows the server found, and every row added since.
  const words = search.trim();
  const found = words && answer?.words === words ? answer.catalog : null;

  useEffect(() => {
    if (!words) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      api
        .topologyCatalog(controller.signal, words)
        .then((catalog) => setAnswer({ words, catalog }))
        .catch(() => {
          // An unanswered search shows every row.
        });
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [words]);

  const names = useMemo(() => new Map(blocks.map((block) => [block.id, block.name])), [blocks]);
  const changed = saved !== null && !sameCatalog(saved, draft);
  const fresh = <T,>(row: T, key: (one: T) => string, rows: T[]) => !rows.some((one) => key(one) === key(row));
  const shows = {
    system: (id: string) =>
      found === null ||
      found.systems.some((one) => one.id === id) ||
      fresh(id, (one) => one, saved?.systems.map((one) => one.id) ?? []),
    node: (id: string) =>
      found === null ||
      found.nodes.some((one) => one.id === id) ||
      fresh(id, (one) => one, saved?.nodes.map((one) => one.id) ?? []),
    edge: (edge: TopologyDeclaredEdge) =>
      found === null ||
      found.edges.some((one) => sameEdge(one, edge)) ||
      !(saved?.edges ?? []).some((one) => sameEdge(one, edge)),
  };

  const save = async () => {
    setSaving(true);
    setError(null);

    try {
      const answer = await api.saveTopologyCatalog(draft);
      setSaved(answer);
      setDraft(answer);
    } catch (failure) {
      setStale(failure instanceof ApiError && failure.status === 409);
      setError(messageOf(failure));
    } finally {
      setSaving(false);
    }
  };

  if (saved === null) {
    return error ? (
      <p className="settings-error" role="alert">
        The topology could not be read: {error}
      </p>
    ) : (
      <BusyBox variant="inline" message="Reading the topology…" />
    );
  }

  return (
    <section className="topo-set" aria-label="Topology">
      <div className="topo-set-head">
        <div className="topo-set-parts" role="tablist" aria-label="Part of the topology">
          {parts.map((one) => (
            <button
              key={one.value}
              type="button"
              role="tab"
              aria-selected={part === one.value}
              onClick={() => setPart(one.value)}
            >
              {one.label}
              <span className="topo-set-count">{count(draft, one.value)}</span>
            </button>
          ))}
        </div>
        <label className="topo-set-search">
          <span className="visually-hidden">Search the topology</span>
          <input
            type="search"
            placeholder="Find a system, block, or connection…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>

      <p className="topo-set-note">
        {saved.savedBy ? `Version ${saved.version ?? 0}, saved by ${saved.savedBy}.` : "Nothing saved yet."}{" "}
        {mayChange
          ? "Changes stay here until you save them for everyone. The map's edit mode changes the same catalog."
          : "Only Admins change the topology."}
        <HelpTip label="Settings → Topology">
          Systems group blocks on the map, and teams can be limited to a system's blocks, so a system keeps its ID when
          it is renamed. Connections are dependencies the traces cannot see; they count in every blast radius. A block
          can have a system, a criticality, a pinned place on the map, or be hidden from it.
        </HelpTip>
      </p>

      {part === "systems" && (
        <SystemsTable catalog={draft} shows={shows.system} mayChange={mayChange} onChange={setDraft} />
      )}
      {part === "connections" && (
        <ConnectionsTable
          catalog={draft}
          blocks={blocks}
          names={names}
          shows={shows.edge}
          mayChange={mayChange}
          onChange={setDraft}
        />
      )}
      {part === "blocks" && (
        <BlocksTable
          catalog={draft}
          blocks={blocks}
          names={names}
          shows={shows.node}
          mayChange={mayChange}
          onChange={setDraft}
        />
      )}
      {part === "hidden" && (
        <HiddenList catalog={draft} names={names} shows={shows.node} mayChange={mayChange} onChange={setDraft} />
      )}

      {error && (
        <p className="settings-error" role="alert">
          {error}
          {stale && (
            <button type="button" className="button small" onClick={() => load()}>
              Reload
            </button>
          )}
        </p>
      )}

      {mayChange && (
        <div className="topo-set-save">
          <span>{changed ? "Unsaved changes" : "No changes"}</span>
          <button type="button" className="button" disabled={!changed || saving} onClick={() => setDraft(saved)}>
            Discard
          </button>
          <button type="button" className="button primary" disabled={!changed || saving} onClick={() => void save()}>
            {saving ? "Saving…" : "Save for everyone"}
          </button>
        </div>
      )}
    </section>
  );
}

/** How many rows a part holds, for its tab. */
function count(catalog: TopologyCatalog, part: Part): number {
  switch (part) {
    case "systems":
      return catalog.systems.length;
    case "connections":
      return catalog.edges.length;
    case "blocks":
      return catalog.nodes.length;
    case "hidden":
      return catalog.nodes.filter((one) => one.hidden).length;
  }
}

/** A criticality menu, with "None" for none. */
function CriticalityMenu({
  value,
  label,
  disabled,
  onChange,
}: {
  value: TopologyCriticality | null;
  label: string;
  disabled: boolean;
  onChange: (value: TopologyCriticality | null) => void;
}) {
  return (
    <select
      aria-label={label}
      value={value ?? ""}
      disabled={disabled}
      onChange={(event) => onChange((event.target.value || null) as TopologyCriticality | null)}
    >
      <option value="">None</option>
      {criticalities.map((one) => (
        <option key={one.value} value={one.value}>
          {one.label}
        </option>
      ))}
    </select>
  );
}

/** Props shared by the tables. */
interface TableProps {
  /** The draft. */
  catalog: TopologyCatalog;
  /** Whether the person may change it. */
  mayChange: boolean;
  /** Changes the draft. */
  onChange: (catalog: TopologyCatalog) => void;
}

/** The systems: name, criticality, how many blocks, and remove; a new one by name. */
function SystemsTable({ catalog, shows, mayChange, onChange }: TableProps & { shows: (id: string) => boolean }) {
  const [name, setName] = useState("");
  const taken = catalog.systems.some((one) => one.name.toLowerCase() === name.trim().toLowerCase());
  const rows = catalog.systems.filter((one) => shows(one.id));

  return (
    <div className="topo-set-table-wrap">
      <table className="topo-set-table">
        <thead>
          <tr>
            <th scope="col">System</th>
            <th scope="col">Criticality</th>
            <th scope="col" className="num">
              Blocks
            </th>
            {mayChange && <th scope="col" aria-label="Actions" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((system) => (
            <tr key={system.id}>
              <td>
                <input
                  key={`${system.id}:${system.name}`}
                  aria-label={`Name of ${system.name}`}
                  defaultValue={system.name}
                  disabled={!mayChange}
                  maxLength={100}
                  onBlur={(event) => {
                    const next = event.target.value.trim();

                    if (next && next !== system.name) {
                      onChange(changeSystem(catalog, system.id, { name: next }));
                    }
                  }}
                />
              </td>
              <td>
                <CriticalityMenu
                  value={system.criticality}
                  label={`Criticality of ${system.name}`}
                  disabled={!mayChange}
                  onChange={(criticality) => onChange(changeSystem(catalog, system.id, { criticality }))}
                />
              </td>
              <td className="num">{catalog.nodes.filter((one) => one.system === system.id).length}</td>
              {mayChange && (
                <td className="topo-set-actions">
                  <button
                    type="button"
                    className="button small quiet"
                    aria-label={`Remove ${system.name}`}
                    onClick={() => onChange(removeSystem(catalog, system.id))}
                  >
                    Remove
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && (
        <p className="topo-set-note">No system{catalog.systems.length > 0 ? " matches" : " yet"}.</p>
      )}
      {mayChange && (
        <form
          className="topo-set-add"
          onSubmit={(event) => {
            event.preventDefault();

            if (name.trim() && !taken) {
              onChange({
                ...catalog,
                systems: [...catalog.systems, { id: newSystemId(), name: name.trim(), criticality: null }],
              });
              setName("");
            }
          }}
        >
          <input
            aria-label="New system's name"
            placeholder="New system, such as Shop"
            value={name}
            maxLength={100}
            onChange={(event) => setName(event.target.value)}
          />
          <button type="submit" className="button" disabled={!name.trim() || taken}>
            Add system
          </button>
          {taken && <span className="topo-set-why">A system has that name.</span>}
        </form>
      )}
    </div>
  );
}

/** The connections: from, to, kind, criticality, note, and remove; a new one between two blocks. */
function ConnectionsTable({
  catalog,
  blocks,
  names,
  shows,
  mayChange,
  onChange,
}: TableProps & {
  blocks: TopologyNode[];
  names: Map<string, string>;
  shows: (edge: TopologyDeclaredEdge) => boolean;
}) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [kind, setKind] = useState<TopologyEdgeKind>("calls");
  const rows = catalog.edges.filter(shows);
  const target = blocks.some((one) => one.id === to) ? to : to.trim() ? externalId(to) : "";

  return (
    <div className="topo-set-table-wrap">
      <table className="topo-set-table">
        <thead>
          <tr>
            <th scope="col">From</th>
            <th scope="col">Kind</th>
            <th scope="col">To</th>
            <th scope="col">Criticality</th>
            <th scope="col">Note</th>
            {mayChange && <th scope="col" aria-label="Actions" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((edge) => {
            const words = `${blockName(edge.from, names)} ${edge.kind} ${blockName(edge.to, names)}`;

            return (
              <tr key={`${edge.from}|${edge.kind}|${edge.to}`}>
                <td>{blockName(edge.from, names)}</td>
                <td>{declaredKinds.find((one) => one.value === edge.kind)?.label ?? edge.kind}</td>
                <td>{blockName(edge.to, names)}</td>
                <td>
                  <CriticalityMenu
                    value={edge.criticality}
                    label={`Criticality of ${words}`}
                    disabled={!mayChange}
                    onChange={(criticality) => onChange(putEdge(catalog, { ...edge, criticality }, edge))}
                  />
                </td>
                <td>
                  <input
                    key={`${edge.from}|${edge.to}|${edge.note ?? ""}`}
                    aria-label={`Note of ${words}`}
                    defaultValue={edge.note ?? ""}
                    disabled={!mayChange}
                    maxLength={500}
                    onBlur={(event) => {
                      const note = event.target.value.trim() || null;

                      if (note !== edge.note) {
                        onChange(putEdge(catalog, { ...edge, note }, edge));
                      }
                    }}
                  />
                </td>
                {mayChange && (
                  <td className="topo-set-actions">
                    <button
                      type="button"
                      className="button small quiet"
                      aria-label={`Remove ${words}`}
                      onClick={() => onChange(removeEdge(catalog, edge))}
                    >
                      Remove
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 && (
        <p className="topo-set-note">No connection{catalog.edges.length > 0 ? " matches" : " declared yet"}.</p>
      )}
      {mayChange && (
        <form
          className="topo-set-add"
          onSubmit={(event) => {
            event.preventDefault();

            if (from && target && from !== target) {
              onChange(putEdge(catalog, { from, to: target, kind, criticality: null, note: null }));
              setTo("");
            }
          }}
        >
          <select aria-label="New connection from" value={from} onChange={(event) => setFrom(event.target.value)}>
            <option value="">From…</option>
            {blocks.map((one) => (
              <option key={one.id} value={one.id}>
                {blockName(one.id, names)}
              </option>
            ))}
          </select>
          <select
            aria-label="New connection's kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as TopologyEdgeKind)}
          >
            {declaredKinds.map((one) => (
              <option key={one.value} value={one.value}>
                {one.label}
              </option>
            ))}
          </select>
          <input
            aria-label="New connection to"
            list="topo-set-blocks"
            placeholder="To a block, or an outside host"
            value={to}
            onChange={(event) => setTo(event.target.value)}
          />
          <datalist id="topo-set-blocks">
            {blocks.map((one) => (
              <option key={one.id} value={one.id}>
                {blockName(one.id, names)}
              </option>
            ))}
          </datalist>
          <button type="submit" className="button" disabled={!from || !target || from === target}>
            Add connection
          </button>
        </form>
      )}
    </div>
  );
}

/**
 * The blocks with something set: system, criticality, pinned, hidden, or the block it is the same as (ADR 0055); and a
 * block to set something on.
 */
function BlocksTable({
  catalog,
  blocks,
  names,
  shows,
  mayChange,
  onChange,
}: TableProps & { blocks: TopologyNode[]; names: Map<string, string>; shows: (id: string) => boolean }) {
  const [adding, setAdding] = useState("");
  const rows = catalog.nodes.filter((one) => shows(one.id));
  const unset = blocks.filter((one) => !catalog.nodes.some((node) => node.id === one.id));

  return (
    <div className="topo-set-table-wrap">
      <table className="topo-set-table">
        <thead>
          <tr>
            <th scope="col">Block</th>
            <th scope="col">System</th>
            <th scope="col">Criticality</th>
            <th scope="col">Pinned</th>
            <th scope="col">Hidden</th>
            <th scope="col">Same as</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((node) => {
            const name = blockName(node.id, names);

            return (
              <tr key={node.id}>
                <td>{name}</td>
                <td>
                  <select
                    aria-label={`System of ${name}`}
                    value={node.system ?? ""}
                    disabled={!mayChange}
                    onChange={(event) => onChange(setNode(catalog, node.id, { system: event.target.value || null }))}
                  >
                    <option value="">None</option>
                    {catalog.systems.map((one) => (
                      <option key={one.id} value={one.id}>
                        {one.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <CriticalityMenu
                    value={node.criticality}
                    label={`Criticality of ${name}`}
                    disabled={!mayChange}
                    onChange={(criticality) => onChange(setNode(catalog, node.id, { criticality }))}
                  />
                </td>
                <td>
                  {node.pinned ? (
                    mayChange ? (
                      <button
                        type="button"
                        className="button small quiet"
                        aria-label={`Unpin ${name}`}
                        onClick={() => onChange(setNode(catalog, node.id, { pinned: null }))}
                      >
                        Unpin
                      </button>
                    ) : (
                      "Pinned"
                    )
                  ) : (
                    <span className="topo-set-dim">No</span>
                  )}
                </td>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Hide ${name}`}
                    checked={node.hidden}
                    disabled={!mayChange}
                    onChange={(event) => onChange(setNode(catalog, node.id, { hidden: event.target.checked }))}
                  />
                </td>
                <td>
                  {node.sameAs ? (
                    <span className="topo-set-same">
                      <span>{blockName(node.sameAs, names)}</span>
                      {mayChange && (
                        <button
                          type="button"
                          className="button small quiet"
                          aria-label={`Draw ${name} again`}
                          onClick={() => onChange(setNode(catalog, node.id, { sameAs: null }))}
                        >
                          Draw it again
                        </button>
                      )}
                    </span>
                  ) : (
                    <span className="topo-set-dim">Itself</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 && (
        <p className="topo-set-note">No block{catalog.nodes.length > 0 ? " matches" : " has anything set yet"}.</p>
      )}
      {mayChange && unset.length > 0 && (
        <form
          className="topo-set-add"
          onSubmit={(event) => {
            event.preventDefault();

            if (adding) {
              onChange(setNode(catalog, adding, { criticality: "normal" }));
              setAdding("");
            }
          }}
        >
          <select aria-label="Block to set" value={adding} onChange={(event) => setAdding(event.target.value)}>
            <option value="">A block of the map…</option>
            {unset.map((one) => (
              <option key={one.id} value={one.id}>
                {blockName(one.id, names)}
              </option>
            ))}
          </select>
          <button type="submit" className="button" disabled={!adding}>
            Set its system or criticality
          </button>
        </form>
      )}
    </div>
  );
}

/** The hidden blocks, each with Bring back. */
function HiddenList({
  catalog,
  names,
  shows,
  mayChange,
  onChange,
}: TableProps & { names: Map<string, string>; shows: (id: string) => boolean }) {
  const hidden = catalog.nodes.filter((one) => one.hidden && shows(one.id));

  if (hidden.length === 0) {
    return <p className="topo-set-note">No block is hidden from the map.</p>;
  }

  return (
    <ul className="topo-set-hidden">
      {hidden.map((node) => {
        const name = blockName(node.id, names);

        return (
          <li key={node.id}>
            <span>{name}</span>
            {mayChange && (
              <button
                type="button"
                className="button small"
                aria-label={`Bring back ${name}`}
                onClick={() => onChange(setNode(catalog, node.id, { hidden: false }))}
              >
                Bring back
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
