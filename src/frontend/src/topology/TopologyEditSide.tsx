import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import type {
  Topology,
  TopologyCatalog,
  TopologyCriticality,
  TopologyDeclaredEdge,
  TopologyEdgeKind,
  TopologyNode,
} from "../api/types";
import { useDisplayNames } from "../things/useDisplayNames";
import { HelpTip } from "../ui/HelpTip";
import { leastBoxOf, rearrange, type Arrangement } from "./arrangement";
import {
  changeSystem,
  criticalities,
  declaredKinds,
  addDependency,
  dependencyWords,
  externalId,
  groupInto,
  hostId,
  nodeSetting,
  parseNodeId,
  putEdge,
  removeEdge,
  removeSystem,
  sameEdge,
  sameAsChoices,
  setNode,
  setNodes,
} from "./topologyCatalog";
import { edgeSentence, kindWord } from "./topologyFormat";
import { iconOf, TopologyIcon, type TopologyIconName } from "./TopologyParts";

/** What is selected on the map in edit mode: blocks, one edge, or one system, by their IDs. */
export type EditSelection =
  | { kind: "nodes"; ids: string[] }
  | { kind: "edge"; id: string }
  | { kind: "system"; id: string }
  | { kind: "host"; name: string }
  | { kind: "group"; id: string }
  | null;

/** The dialog open beside the map in edit mode, if any. */
export type EditDialog =
  | {
      /** A new dependency, or one being edited. */
      kind: "dependency";
      /** The node ID of the block that depends. */
      from: string;
      /** The node ID of the block it depends on, or null to name it in the dialog. */
      to: string | null;
      /** The declared dependency it edits, or null for a new one. */
      replacing: TopologyDeclaredEdge | null;
    }
  | {
      /** Grouping blocks into a system. */
      kind: "group";
      /** The blocks' node IDs. */
      ids: string[];
    }
  | null;

/** Props for {@link TopologyEditSide}. */
export interface TopologyEditSideProps {
  /** The map as the edit copy draws it. */
  map: Topology;
  /** The edit copy of the catalog. */
  draft: TopologyCatalog;
  /** What is selected. */
  selection: EditSelection;
  /** The dialog open, if any. */
  dialog: EditDialog;
  /** Replaces the edit copy with a changed one. */
  onChange: (next: TopologyCatalog) => void;
  /** Changes the selection. */
  onSelect: (selection: EditSelection) => void;
  /** Opens or closes a dialog. */
  onDialog: (dialog: EditDialog) => void;
  /** Starts connecting from a block, as the Connect tool does. */
  onConnectFrom: (id: string) => void;
  /** The arrangement the picture draws, shared by the map and the city (VEY-224): where groups and blocks stand. */
  arrangement: Arrangement;
  /** Goes up by one with each double click on a group's name, which puts the focus in its name field. */
  renaming?: number;
  /** Draws the dependency the New dependency dialog would add, or nothing; it ends with the dialog. */
  onPreview?: (edge: TopologyDeclaredEdge | null) => void;
  /** The picture being edited: the map, whose cards can be resized, or the city. The map's by default. */
  picture?: "map" | "city";
}

/**
 * The panel beside the map in edit mode (VEY-125 part 2), as the approved mockup draws it: the dialog for a new
 * dependency or a new system when one is open; otherwise what can be set on the selection (a block's system,
 * criticality, pin, and visibility; a declared edge's edit and delete; a system's name, criticality, and blocks); and
 * under it the card that tells the two kinds of edges apart.
 *
 * @param props - The map, the edit copy, the selection, and what changes them.
 * @returns The panel.
 */
export function TopologyEditSide(props: TopologyEditSideProps) {
  const { map, draft, selection, dialog } = props;
  const byId = new Map(map.nodes.map((node) => [node.id, node]));
  const nodes = selection?.kind === "nodes" ? selection.ids.flatMap((id) => byId.get(id) ?? []) : [];
  const edge = selection?.kind === "edge" ? map.edges.find((one) => one.id === selection.id) : undefined;
  const system = selection?.kind === "system" ? draft.systems.find((one) => one.id === selection.id) : undefined;

  return (
    <aside className="topo-side topo-edit-side" aria-label="Edit the selection">
      {dialog?.kind === "dependency" ? (
        <DependencyDialog key={`${dialog.from}>${dialog.to ?? ""}`} {...props} dialog={dialog} />
      ) : dialog?.kind === "group" ? (
        <GroupDialog {...props} ids={dialog.ids} />
      ) : nodes.length === 1 && nodes[0] ? (
        <BlockPanel {...props} node={nodes[0]} />
      ) : nodes.length > 1 ? (
        <BlocksPanel {...props} nodes={nodes} />
      ) : edge ? (
        <EdgePanel {...props} edge={edge} byId={byId} />
      ) : system ? (
        <SystemPanel key={system.id} {...props} system={system} />
      ) : selection?.kind === "host" ? (
        <HostPanel key={selection.name} {...props} name={selection.name} />
      ) : selection?.kind === "group" ? (
        <GroupPanel key={selection.id} {...props} id={selection.id} />
      ) : (
        <section className="topo-edit-card">
          <header className="topo-side-head">
            <h2 className="topo-caps">Editing the map</h2>
            <HelpTip label="editing the map">
              Changes stay on this screen until you save them; Save applies them for everyone. Undo takes them back one
              at a time, and Cancel drops them all.
            </HelpTip>
          </header>
          <p className="topo-hint">
            Select a block or an edge to change it; Shift adds blocks to the selection, and dragging over empty space
            selects every block inside. Pick Connect to draw a dependency telemetry cannot see. Drag a block or a group's name
            to move it, and a group's corner to resize it; the map and the city share where things stand. Double-click a
            group's name to rename it.
          </p>
        </section>
      )}

      <TwoKinds />
    </aside>
  );
}

/** The card that tells telemetry's edges from declared ones, as the approved mockup draws it. */
function TwoKinds() {
  return (
    <section className="topo-edit-card topo-two-kinds" aria-labelledby="topo-two-kinds">
      <header className="topo-side-head">
        <h2 id="topo-two-kinds" className="topo-caps">
          Two kinds of edges
        </h2>
        <HelpTip label="the two kinds of edges">
          Veyra draws an edge when telemetry shows one block calling or reading another. What telemetry cannot see, such
          as a queue between two services or a fallback provider, you declare by hand.
        </HelpTip>
      </header>
      <dl>
        <div>
          <dt>
            <span className="topo-key-line" aria-hidden="true" />
            From telemetry
          </dt>
          <dd>Solid. Can be hidden, not deleted or edited.</dd>
        </div>
        <div>
          <dt className="declared">
            <span className="topo-key-line declared" aria-hidden="true" />
            Declared
          </dt>
          <dd>Dashed. Edit, move or delete; kept until someone removes it.</dd>
        </div>
      </dl>
    </section>
  );
}

/** Props for {@link CriticalityChoice}. */
interface CriticalityChoiceProps {
  /** The criticality chosen, or null for none. */
  value: TopologyCriticality | null;
  /** Chooses one; choosing the one chosen clears it. */
  onChange: (value: TopologyCriticality | null) => void;
  /** What it sets, for screen readers. */
  label: string;
}

/** Critical, Normal, and Low as one row of buttons, the chosen one pressed. */
function CriticalityChoice({ value, onChange, label }: CriticalityChoiceProps) {
  return (
    <div className="topo-edit-seg" role="group" aria-label={label}>
      {criticalities.map((one) => (
        <button
          key={one.value}
          type="button"
          className={one.value}
          aria-pressed={value === one.value}
          onClick={() => onChange(value === one.value ? null : one.value)}
        >
          {one.label}
        </button>
      ))}
    </div>
  );
}

/** A dialog's heading with its close button. */
function DialogHead({ id, title, lead, onClose }: { id: string; title: string; lead: string; onClose: () => void }) {
  return (
    <header className="topo-dialog-head">
      <div>
        <h2 id={id}>{title}</h2>
        <p>{lead}</p>
      </div>
      <button type="button" className="topo-edit-icon" aria-label="Close" onClick={onClose}>
        <TopologyIcon name="close" />
      </button>
    </header>
  );
}

/**
 * The New dependency dialog, as the approved mockup draws it: From, To (a block on the map, or a new outside host or
 * queue typed in, marked "new external"), Kind, what the dependency means in words, Criticality, and a Note. It also
 * edits a declared dependency.
 */
function DependencyDialog({
  map,
  draft,
  dialog,
  onChange,
  onDialog,
  onSelect,
  onPreview,
}: TopologyEditSideProps & { dialog: Extract<EditDialog, { kind: "dependency" }> }) {
  const titleId = useId();
  const listId = useId();
  const toRef = useRef<HTMLInputElement>(null);
  const replacing = dialog.replacing;
  const from = map.nodes.find((node) => node.id === dialog.from);
  const nameOf = (id: string | null) =>
    id === null ? "" : (map.nodes.find((node) => node.id === id)?.name ?? parseNodeId(id).name);
  const [toText, setToText] = useState(nameOf(dialog.to));
  const [kind, setKind] = useState<TopologyEdgeKind>(replacing?.kind ?? "calls");
  const [criticality, setCriticality] = useState<TopologyCriticality | null>(replacing?.criticality ?? null);
  const [note, setNote] = useState(replacing?.note ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const fromName = from?.name ?? parseNodeId(dialog.from).name;
  const others = map.nodes.filter((node) => node.id !== dialog.from);
  const typed = toText.trim();
  // A typed name picks the block of that name, the one in the same environment first; otherwise it is new.
  const matches = others.filter((node) => node.name.toLowerCase() === typed.toLowerCase());
  const target =
    (dialog.to !== null && nameOf(dialog.to) === toText
      ? map.nodes.find((node) => node.id === dialog.to)
      : undefined) ??
    matches.find((node) => node.environment === from?.environment) ??
    matches[0];
  const toId = target ? target.id : typed ? externalId(typed) : null;

  useEffect(() => {
    toRef.current?.focus();
  }, []);

  // The map draws what the dialog would add while it is open, as the approved mockup shows the line being connected.
  useEffect(() => {
    if (!onPreview || replacing) {
      return undefined;
    }

    onPreview(toId ? { from: dialog.from, to: toId, kind, criticality, note: null } : null);

    return () => onPreview(null);
  }, [onPreview, replacing, dialog.from, toId, kind, criticality]);

  const submit = (event: FormEvent) => {
    event.preventDefault();

    if (!toId) {
      setProblem("Name the block it depends on.");

      return;
    }

    if (toId === dialog.from) {
      setProblem("A block cannot depend on itself.");

      return;
    }

    if (typed.length > 100) {
      setProblem("A name has at most 100 characters.");

      return;
    }

    const edge: TopologyDeclaredEdge = {
      from: dialog.from,
      to: toId,
      kind,
      criticality,
      note: note.trim() || null,
    };

    if (draft.edges.some((one) => sameEdge(one, edge) && !(replacing && sameEdge(one, replacing)))) {
      setProblem(`${fromName} already ${kindWord(kind)} ${target?.name ?? typed} as a declared dependency.`);

      return;
    }

    onChange(replacing ? putEdge(draft, edge, replacing) : addDependency(draft, edge, !target));
    onDialog(null);
    onSelect(null);
  };

  return (
    <form className="topo-edit-card topo-dialog" role="dialog" aria-labelledby={titleId} onSubmit={submit} noValidate>
      <DialogHead
        id={titleId}
        title={replacing ? "Edit dependency" : "New dependency"}
        lead="Draw what telemetry cannot see."
        onClose={() => onDialog(null)}
      />

      <div className="topo-field">
        <span className="topo-field-label" id={`${titleId}-from`}>
          From
        </span>
        <p className="topo-input topo-input-fixed" aria-labelledby={`${titleId}-from`}>
          {from && <TopologyIcon name={iconOf(from)} className="accent" />}
          <span>{fromName}</span>
        </p>
      </div>

      <label className="topo-field">
        <span className="topo-field-label">To</span>
        <span className="topo-input">
          <TopologyIcon name={target ? iconOf(target) : "globe"} className="accent" />
          <input
            ref={toRef}
            list={listId}
            value={toText}
            maxLength={100}
            placeholder="A block, or a host or queue outside"
            onChange={(event) => {
              setToText(event.target.value);
              setProblem(null);
            }}
          />
          {!target && typed && <span className="topo-new">new external</span>}
        </span>
        <datalist id={listId}>
          {others.map((node) => (
            <option key={node.id} value={node.name}>
              {[node.label, node.environment].filter(Boolean).join(" · ")}
            </option>
          ))}
        </datalist>
      </label>

      <fieldset className="topo-field">
        <legend className="topo-field-label">Kind</legend>
        <div className="topo-kinds">
          {declaredKinds.map((one) => (
            <button key={one.value} type="button" aria-pressed={kind === one.value} onClick={() => setKind(one.value)}>
              {one.label}
            </button>
          ))}
        </div>
        <p className="topo-field-help">{dependencyWords(kind, fromName, target?.name ?? (typed || "…"))}</p>
      </fieldset>

      <div className="topo-field">
        <span className="topo-field-label">Criticality</span>
        <CriticalityChoice value={criticality} onChange={setCriticality} label="Criticality of the dependency" />
      </div>

      <label className="topo-field">
        <span className="topo-field-label">Note</span>
        <span className="topo-input">
          <input
            value={note}
            maxLength={500}
            placeholder="Why it is there, such as a fallback"
            onChange={(event) => setNote(event.target.value)}
          />
        </span>
      </label>

      {problem && (
        <p className="topo-edit-problem" role="alert">
          {problem}
        </p>
      )}

      <div className="topo-dialog-actions">
        <button type="button" className="button" onClick={() => onDialog(null)}>
          Cancel
        </button>
        <button type="submit" className="button primary">
          {replacing ? "Save dependency" : "Add dependency"}
        </button>
      </div>
    </form>
  );
}

/** The dialog that groups the selected blocks into a system: a new one, or one that exists, by its name. */
function GroupDialog({ map, draft, ids, onChange, onDialog, onSelect }: TopologyEditSideProps & { ids: string[] }) {
  const titleId = useId();
  const listId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [criticality, setCriticality] = useState<TopologyCriticality | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const trimmed = name.trim();
  const existing = draft.systems.find((one) => one.name.toLowerCase() === trimmed.toLowerCase());
  const names = ids.map((id) => map.nodes.find((node) => node.id === id)?.name ?? parseNodeId(id).name);

  useEffect(() => {
    nameRef.current?.focus();
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();

    if (!trimmed) {
      setProblem("Name the system.");

      return;
    }

    if (trimmed.length > 100) {
      setProblem("A name has at most 100 characters.");

      return;
    }

    const grouped = groupInto(draft, trimmed, criticality, ids);
    onChange(grouped.catalog);
    onDialog(null);
    onSelect({ kind: "system", id: grouped.system });
  };

  return (
    <form className="topo-edit-card topo-dialog" role="dialog" aria-labelledby={titleId} onSubmit={submit} noValidate>
      <DialogHead
        id={titleId}
        title="Group into a system"
        lead={`${names.length} ${names.length === 1 ? "block" : "blocks"}: ${names.join(", ")}`}
        onClose={() => onDialog(null)}
      />

      <label className="topo-field">
        <span className="topo-field-label">System name</span>
        <span className="topo-input">
          <TopologyIcon name="group" className="accent" />
          <input
            ref={nameRef}
            list={listId}
            value={name}
            maxLength={100}
            placeholder="Such as Shop or Billing"
            onChange={(event) => {
              setName(event.target.value);
              setProblem(null);
            }}
          />
          {existing && <span className="topo-new">adds to it</span>}
        </span>
        <datalist id={listId}>
          {draft.systems.map((one) => (
            <option key={one.id} value={one.name} />
          ))}
        </datalist>
      </label>

      <div className="topo-field">
        <span className="topo-field-label">Criticality</span>
        <CriticalityChoice value={criticality} onChange={setCriticality} label="Criticality of the system" />
        <p className="topo-field-help">
          {existing
            ? `The blocks join ${existing.name}${criticality ? `, which becomes ${criticality}` : ""}.`
            : "A system is a frame around blocks that work together, such as everything behind the shop."}
        </p>
      </div>

      {problem && (
        <p className="topo-edit-problem" role="alert">
          {problem}
        </p>
      )}

      <div className="topo-dialog-actions">
        <button type="button" className="button" onClick={() => onDialog(null)}>
          Cancel
        </button>
        <button type="submit" className="button primary">
          Group
        </button>
      </div>
    </form>
  );
}

/** What can be set on one selected block: its system, criticality, pin, and visibility. */
function BlockPanel({
  map,
  draft,
  node,
  onChange,
  onSelect,
  onConnectFrom,
  arrangement,
  picture = "map",
}: TopologyEditSideProps & { node: TopologyNode }) {
  const setting = nodeSetting(draft, node.id);
  const systemId = useId();
  const placed = arrangement.blocks.get(node.id);
  const placedIn = arrangement.groups.find((one) => one.id === placed?.group);
  const choices = sameAsChoices(map, node.id);
  const standsFor = draft.nodes.filter((one) => one.sameAs === node.id);

  return (
    <section className="topo-edit-card" aria-labelledby={`${systemId}-title`}>
      <header className="topo-side-head">
        <h2 id={`${systemId}-title`} className="topo-caps">
          Selected block
        </h2>
        <HelpTip label="the selected block in edit mode">
          Put the block in a system, say how much it matters, pin it where you want it, or hide it. Changes show on the
          map at once and are saved for everyone with Save.
        </HelpTip>
      </header>
      <div className="topo-who">
        <span className="topo-who-icon">
          <TopologyIcon name={iconOf(node)} size={18} />
        </span>
        <div>
          <h3>{node.name}</h3>
          <p>
            {[node.declared ? "Declared · no telemetry" : node.label, node.environment].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>

      <label className="topo-field" htmlFor={systemId}>
        <span className="topo-field-label">System</span>
        <select
          id={systemId}
          className="topo-select"
          value={setting.system ?? ""}
          onChange={(event) => onChange(setNode(draft, node.id, { system: event.target.value || null }))}
        >
          <option value="">No system</option>
          {draft.systems.map((one) => (
            <option key={one.id} value={one.id}>
              {one.name}
            </option>
          ))}
        </select>
      </label>

      <div className="topo-field">
        <span className="topo-field-label">Criticality</span>
        <CriticalityChoice
          value={setting.criticality}
          onChange={(criticality) => onChange(setNode(draft, node.id, { criticality }))}
          label={`Criticality of ${node.name}`}
        />
      </div>

      {choices.length > 0 && (
        <label className="topo-field" htmlFor={`${systemId}-same`}>
          <span className="topo-field-label">Same as</span>
          <select
            id={`${systemId}-same`}
            className="topo-select"
            aria-describedby={`${systemId}-same-help`}
            value={setting.sameAs ?? ""}
            onChange={(event) => {
              const sameAs = event.target.value || null;

              onChange(setNode(draft, node.id, { sameAs }));

              if (sameAs) {
                onSelect({ kind: "nodes", ids: [sameAs] });
              }
            }}
          >
            <option value="">Itself</option>
            {choices.map((one) => (
              <option key={one.id} value={one.id}>
                {[one.name, one.environment].filter(Boolean).join(" · ")}
              </option>
            ))}
          </select>
          <small id={`${systemId}-same-help`} className="topo-field-help">
            When one server or service arrives under two names, such as the address an application uses and the name an
            agent gives it. Its calls and lines join the other block, which stands for both.
          </small>
        </label>
      )}

      {standsFor.length > 0 && (
        <div className="topo-field">
          <span className="topo-field-label">Stands for</span>
          <ul className="topo-stands-for">
            {standsFor.map((one) => (
              <li key={one.id}>
                <span>{parseNodeId(one.id).name}</span>
                <button
                  type="button"
                  className="button small"
                  onClick={() => onChange(setNode(draft, one.id, { sameAs: null }))}
                >
                  Draw it again
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="topo-field">
        <span className="topo-field-label">Place</span>
        {placed?.placed ? (
          <p className="topo-edit-place">
            <TopologyIcon name="pin" className="accent" />
            Placed by hand in {placedIn?.name ?? "its group"}
            <button
              type="button"
              className="button small"
              onClick={() => onChange(rearrange(draft, arrangement, { blocks: new Map([[node.id, null]]) }))}
            >
              Put back
            </button>
          </p>
        ) : (
          <p className="topo-field-help">
            In its column in {placedIn?.name ?? "its group"}. Drag it, or move it with the arrow keys, to place it; the
            map and the city show it where you put it.
          </p>
        )}
      </div>

      {picture === "map" && (
        <div className="topo-field">
          <span className="topo-field-label">Size</span>
          {setting.size ? (
            <p className="topo-edit-place">
              {Math.round(setting.size.width)} × {Math.round(setting.size.height)}
              <button
                type="button"
                className="button small"
                onClick={() => onChange(setNode(draft, node.id, { size: null }))}
              >
                Default size
              </button>
            </p>
          ) : (
            <p className="topo-field-help">
              The card's own size. Drag its corner, or hold Alt with the arrow keys, to make it larger so a long name
              shows.
            </p>
          )}
        </div>
      )}

      <div className="topo-dialog-actions">
        <button type="button" className="button" onClick={() => onConnectFrom(node.id)}>
          <TopologyIcon name="connect" />
          Connect from here
        </button>
        <button
          type="button"
          className="button"
          onClick={() => {
            onChange(setNode(draft, node.id, { hidden: true }));
            onSelect(null);
          }}
        >
          <TopologyIcon name="hide" />
          Hide
        </button>
      </div>
      {node.declared && (
        <p className="topo-hint">
          Only declared edges name {node.name}; it leaves the map with the last of them.{" "}
          {map.edges.filter((edge) => edge.from === node.id || edge.to === node.id).length} on the map now.
        </p>
      )}
    </section>
  );
}

/** What can be done with several selected blocks: group them, or hide them. */
function BlocksPanel({
  draft,
  nodes,
  onChange,
  onSelect,
  onDialog,
}: TopologyEditSideProps & { nodes: TopologyNode[] }) {
  return (
    <section className="topo-edit-card" aria-labelledby="topo-edit-blocks">
      <header className="topo-side-head">
        <h2 id="topo-edit-blocks" className="topo-caps">
          {nodes.length} blocks selected
        </h2>
        <HelpTip label="the selected blocks">
          Group them into a system, or hide them. Shift and a click adds a block or takes it out of the selection.
        </HelpTip>
      </header>
      <ul className="topo-edit-list">
        {nodes.map((node) => (
          <li key={node.id}>
            <TopologyIcon name={iconOf(node)} />
            <span>{node.name}</span>
          </li>
        ))}
      </ul>
      <div className="topo-dialog-actions">
        <button
          type="button"
          className="button primary"
          onClick={() => onDialog({ kind: "group", ids: nodes.map((node) => node.id) })}
        >
          <TopologyIcon name="group" />
          Group…
        </button>
        <button
          type="button"
          className="button"
          onClick={() => {
            onChange(
              setNodes(
                draft,
                nodes.map((node) => node.id),
                { hidden: true },
              ),
            );
            onSelect(null);
          }}
        >
          <TopologyIcon name="hide" />
          Hide
        </button>
      </div>
    </section>
  );
}

/** A selected edge: a declared one can be edited or deleted; one from telemetry says why it cannot. */
function EdgePanel({
  draft,
  edge,
  byId,
  onChange,
  onSelect,
  onDialog,
}: TopologyEditSideProps & { edge: Topology["edges"][number]; byId: Map<string, TopologyNode> }) {
  const from = byId.get(edge.from)?.name ?? edge.from;
  const to = byId.get(edge.to)?.name ?? edge.to;
  const declared = draft.edges.find((one) => sameEdge(one, edge));

  return (
    <section className="topo-edit-card" aria-labelledby="topo-edit-edge">
      <header className="topo-side-head">
        <h2 id="topo-edit-edge" className="topo-caps">
          {declared ? "Declared edge" : "Edge from telemetry"}
        </h2>
        <HelpTip label="the selected edge">
          {declared
            ? "Declared by hand: edit what it is, how much it matters, and why it is there, or delete it with the Delete key."
            : "Telemetry shows this dependency, so it cannot be edited or deleted. Hide one of its blocks to leave it out."}
        </HelpTip>
      </header>
      <p className="topo-edit-sentence">{edgeSentence(edge, from, to)}</p>
      {declared ? (
        <div className="topo-dialog-actions">
          <button
            type="button"
            className="button primary"
            onClick={() => onDialog({ kind: "dependency", from: declared.from, to: declared.to, replacing: declared })}
          >
            <TopologyIcon name="edit" />
            Edit…
          </button>
          <button
            type="button"
            className="button danger"
            onClick={() => {
              onChange(removeEdge(draft, declared));
              onSelect(null);
            }}
          >
            Delete
          </button>
        </div>
      ) : (
        <p className="topo-hint">
          From telemetry: solid, drawn from what {from} sends. It can be hidden with one of its blocks, not deleted or
          edited.
        </p>
      )}
    </section>
  );
}

/**
 * A selected host (VEY-211): how much it matters, the blocks telemetry sees on it, and the blocks declared to run on
 * it, which can be taken off; a block telemetry puts on no host can be declared to run here.
 */
function HostPanel({
  map,
  draft,
  name,
  onChange,
  arrangement,
  renaming = 0,
}: TopologyEditSideProps & { name: string }) {
  const names = useDisplayNames();
  const titleId = useId();
  const pickId = useId();
  const [pick, setPick] = useState("");
  const id = hostId(name);
  const setting = nodeSetting(draft, id);
  const byId = new Map(map.nodes.map((node) => [node.id, node]));
  const declared = draft.edges.filter((edge) => edge.kind === "runs-on" && edge.to === id);
  const declaredIds = new Set(declared.map((edge) => edge.from));
  const seen = map.nodes.filter(
    (node) => node.kind !== "host" && node.host?.toLowerCase() === name.toLowerCase() && !declaredIds.has(node.id),
  );
  const choices = map.nodes
    .filter((node) => node.kind !== "host" && !node.host && !declaredIds.has(node.id))
    .sort((a, b) => a.name.localeCompare(b.name));
  const add = () => {
    if (pick) {
      onChange(putEdge(draft, { from: pick, to: id, kind: "runs-on", criticality: null, note: null }));
      setPick("");
    }
  };

  return (
    <section className="topo-edit-card" aria-label={`Host ${name}`}>
      <header className="topo-side-head">
        <h2 id={titleId} className="topo-caps">
          Host
        </h2>
        <HelpTip label="the selected host">
          The machine a frame stands for. Say how much it matters, and which blocks run on it when telemetry cannot
          tell: a block that sends no host name, or something outside. Telemetry wins: a block that names its own host
          stays there.
        </HelpTip>
      </header>
      <div className="topo-who">
        <span className="topo-who-icon">
          <TopologyIcon name="host" size={18} />
        </span>
        <div>
          <h3>{name}</h3>
          <p>
            {seen.length} {seen.length === 1 ? "block" : "blocks"} seen on it
          </p>
        </div>
      </div>

      <NameForm
        label="Display name"
        icon="host"
        value={names.nameOf("host", name) ?? ""}
        placeholder={name}
        focus={renaming}
        help="A label for this host everywhere in Veyra, saved at once for everyone; its name in telemetry stays. Leave it empty for its own name."
        onSave={async (next) => {
          try {
            await names.setName("host", name, next || null);

            return null;
          } catch {
            return "The display name could not be saved.";
          }
        }}
      />

      <GroupBoxField draft={draft} arrangement={arrangement} id={`host:${name}`} onChange={onChange} />

      <div className="topo-field">
        <span className="topo-field-label">Criticality</span>
        <CriticalityChoice
          value={setting.criticality}
          onChange={(criticality) => onChange(setNode(draft, id, { criticality }))}
          label={`Criticality of ${name}`}
        />
      </div>

      <div className="topo-field">
        <span className="topo-field-label">Declared to run here</span>
        {declared.length === 0 ? (
          <p className="topo-field-help">None. Telemetry places the blocks it can.</p>
        ) : (
          <ul className="topo-edit-list">
            {declared.map((edge) => {
              const block = byId.get(edge.from);
              const blockName = block?.name ?? parseNodeId(edge.from).name;

              return (
                <li key={edge.from}>
                  {block && <TopologyIcon name={iconOf(block)} />}
                  <span>{blockName}</span>
                  <button
                    type="button"
                    className="button small quiet"
                    aria-label={`Take ${blockName} off ${name}`}
                    onClick={() => onChange(removeEdge(draft, edge))}
                  >
                    Take off
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="topo-field">
        <label className="topo-field-label" htmlFor={pickId}>
          A block that runs here
        </label>
        {choices.length === 0 ? (
          <p className="topo-field-help">Every block on the map runs where telemetry puts it.</p>
        ) : (
          <span className="topo-edit-rename">
            <select id={pickId} className="topo-select" value={pick} onChange={(event) => setPick(event.target.value)}>
              <option value="">Choose a block</option>
              {choices.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.name}
                </option>
              ))}
            </select>
            <button type="button" className="button small" disabled={!pick} onClick={add}>
              Add
            </button>
          </span>
        )}
      </div>
    </section>
  );
}

/** A selected system: its name, its criticality, its blocks, each of which can be moved out, and removing it. */
function SystemPanel({
  map,
  draft,
  system,
  onChange,
  onSelect,
  arrangement,
  renaming = 0,
}: TopologyEditSideProps & { system: TopologyCatalog["systems"][number] }) {
  const nameId = useId();
  const [name, setName] = useState(system.name);
  const input = useFocusOn(renaming);
  const [problem, setProblem] = useState<string | null>(null);
  const members = map.nodes.filter((node) => node.system === system.id);
  const rename = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();

    if (!trimmed || trimmed.length > 100) {
      setProblem("A system's name has 1 to 100 characters.");

      return;
    }

    if (draft.systems.some((one) => one.id !== system.id && one.name.toLowerCase() === trimmed.toLowerCase())) {
      setProblem(`Another system is called ${trimmed}.`);

      return;
    }

    if (trimmed !== system.name) {
      onChange(changeSystem(draft, system.id, { name: trimmed }));
    }
  };

  return (
    <section className="topo-edit-card" aria-labelledby={`${nameId}-title`}>
      <header className="topo-side-head">
        <h2 id={`${nameId}-title`} className="topo-caps">
          System
        </h2>
        <HelpTip label="the selected system">
          A frame around blocks that work together. Rename it, say how much it matters, move blocks out, or remove it;
          its blocks stay on the map. Drag its name to move it and its corner to resize it, on the map or in the city.
        </HelpTip>
      </header>
      <form className="topo-field" onSubmit={rename} noValidate>
        <label className="topo-field-label" htmlFor={nameId}>
          Name
        </label>
        <span className="topo-edit-rename">
          <span className="topo-input">
            <TopologyIcon name="group" className="accent" />
            <input
              ref={input}
              id={nameId}
              value={name}
              maxLength={100}
              onChange={(event) => {
                setName(event.target.value);
                setProblem(null);
              }}
            />
          </span>
          <button type="submit" className="button small" disabled={name.trim() === system.name}>
            Rename
          </button>
        </span>
        {problem && (
          <span className="topo-edit-problem" role="alert">
            {problem}
          </span>
        )}
      </form>

      <GroupBoxField draft={draft} arrangement={arrangement} id={system.id} onChange={onChange} />

      <div className="topo-field">
        <span className="topo-field-label">Criticality</span>
        <CriticalityChoice
          value={system.criticality}
          onChange={(criticality) => onChange(changeSystem(draft, system.id, { criticality }))}
          label={`Criticality of ${system.name}`}
        />
      </div>

      <div className="topo-field">
        <span className="topo-field-label">
          {members.length} {members.length === 1 ? "block" : "blocks"}
        </span>
        {members.length === 0 ? (
          <p className="topo-field-help">
            Select blocks and pick Group, or choose this system on a block, to add them.
          </p>
        ) : (
          <ul className="topo-edit-list">
            {members.map((node) => (
              <li key={node.id}>
                <TopologyIcon name={iconOf(node)} />
                <span>{node.name}</span>
                <button
                  type="button"
                  className="button small quiet"
                  aria-label={`Move ${node.name} out of ${system.name}`}
                  onClick={() => onChange(setNode(draft, node.id, { system: null }))}
                >
                  Move out
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="topo-dialog-actions">
        <button
          type="button"
          className="button danger"
          onClick={() => {
            onChange(removeSystem(draft, system.id));
            onSelect(null);
          }}
        >
          Remove system
        </button>
      </div>
    </section>
  );
}

/**
 * A selected group that is neither a system nor a host (VEY-224): an environment, whose name in both pictures can be a
 * label of its own, the blocks in no group, or the outside. Each can be moved and resized.
 */
function GroupPanel({ draft, id, onChange, arrangement, renaming = 0 }: TopologyEditSideProps & { id: string }) {
  const group = arrangement.groups.find((one) => one.id === id);

  if (!group) {
    return null;
  }

  const own = id.startsWith("environment:") ? id.slice("environment:".length) : group.name;

  return (
    <section className="topo-edit-card" aria-label={group.name}>
      <header className="topo-side-head">
        <h2 className="topo-caps">{group.kind === "environment" ? "Environment" : "Group"}</h2>
        <HelpTip label="the selected group">
          {group.kind === "environment"
            ? "The blocks of one environment. Give it a name of its own for the map and the city; telemetry and filters keep the environment's name. Drag its name to move it and its corner to resize it."
            : "The blocks in no group, or those outside. Drag its name to move it and its corner to resize it."}
        </HelpTip>
      </header>
      {group.kind === "environment" ? (
        <NameForm
          label="Name in the map and the city"
          icon="layers"
          value={group.name === own ? "" : group.name}
          placeholder={own}
          focus={renaming}
          help="Saved with Save. Leave it empty for the environment's own name."
          onSave={(next) => {
            onChange(rearrange(draft, arrangement, { labels: new Map([[id, next || null]]) }));

            return Promise.resolve(null);
          }}
        />
      ) : (
        <div className="topo-who">
          <span className="topo-who-icon">
            <TopologyIcon name={group.kind === "outside" ? "globe" : "group"} size={18} />
          </span>
          <div>
            <h3>{group.name}</h3>
            <p>
              {group.members.length} {group.members.length === 1 ? "block" : "blocks"}
            </p>
          </div>
        </div>
      )}
      <GroupBoxField draft={draft} arrangement={arrangement} id={id} onChange={onChange} />
    </section>
  );
}

/**
 * A ref that takes the focus each time a count goes up, as a double click on a group's name asks (VEY-224).
 *
 * @param count - Goes up by one with each request; 0 asks for nothing.
 * @returns The ref to put on the field.
 */
function useFocusOn(count: number) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (count > 0) {
      ref.current?.focus();
      ref.current?.select();
    }
  }, [count]);

  return ref;
}

/** Props for {@link NameForm}. */
interface NameFormProps {
  /** The field's label. */
  label: string;
  /** The icon in the field. */
  icon: TopologyIconName;
  /** The name now, or empty for the thing's own. */
  value: string;
  /** The thing's own name, shown when the field is empty. */
  placeholder: string;
  /** Goes up with each request to put the focus in the field. */
  focus: number;
  /** What saving does, in a sentence. */
  help: string;
  /** Saves the name, empty for none; answers why it could not, or null. */
  onSave: (name: string) => Promise<string | null>;
}

/** A name field with its Rename button, for a host's display name or an environment's label (VEY-224). */
function NameForm({ label, icon, value, placeholder, focus, help, onSave }: NameFormProps) {
  const fieldId = useId();
  const [name, setName] = useState(value);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useFocusOn(focus);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();

    if (trimmed.length > 100) {
      setProblem("A name has up to 100 characters.");

      return;
    }

    void onSave(trimmed).then(setProblem);
  };

  return (
    <form className="topo-field" onSubmit={submit} noValidate>
      <label className="topo-field-label" htmlFor={fieldId}>
        {label}
      </label>
      <span className="topo-edit-rename">
        <span className="topo-input">
          <TopologyIcon name={icon} className="accent" />
          <input
            ref={input}
            id={fieldId}
            value={name}
            placeholder={placeholder}
            maxLength={100}
            onChange={(event) => {
              setName(event.target.value);
              setProblem(null);
            }}
          />
        </span>
        <button type="submit" className="button small" disabled={name.trim() === value.trim()}>
          Rename
        </button>
      </span>
      <span className="topo-field-help">{help}</span>
      {problem && (
        <span className="topo-edit-problem" role="alert">
          {problem}
        </span>
      )}
    </form>
  );
}

/** Props for {@link GroupBoxField}. */
interface GroupBoxFieldProps {
  /** The edit copy of the catalog. */
  draft: TopologyCatalog;
  /** The arrangement as drawn. */
  arrangement: Arrangement;
  /** The group's ID. */
  id: string;
  /** Replaces the edit copy. */
  onChange: (next: TopologyCatalog) => void;
}

/** A group's size, and a button that shrinks it to hold just its blocks (VEY-224). */
function GroupBoxField({ draft, arrangement, id, onChange }: GroupBoxFieldProps) {
  const group = arrangement.groups.find((one) => one.id === id);

  if (!group) {
    return null;
  }

  const least = leastBoxOf(arrangement, id);
  const fitted = Math.round(group.width) <= Math.round(least.width) && Math.round(group.height) <= Math.round(least.height);

  return (
    <div className="topo-field">
      <span className="topo-field-label">Size</span>
      <p className="topo-edit-place">
        {Math.round(group.width)} × {Math.round(group.height)}
        {!fitted && (
          <button
            type="button"
            className="button small"
            onClick={() => onChange(rearrange(draft, arrangement, { groups: new Map([[id, { ...group, ...least }]]) }))}
          >
            Fit to its blocks
          </button>
        )}
      </p>
      <span className="topo-field-help">Drag its corner on the map or in the city; Alt and the arrow keys on its name.</span>
    </div>
  );
}
