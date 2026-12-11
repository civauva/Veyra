import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { api, ApiError } from "../api/client";
import type {
  TopologyMapBlockKind,
  TopologyMapDocument,
  TopologyMapSuggestion,
  TopologyMapSummary,
} from "../api/types";
import { useAssistantPage } from "../assistant";
import { useMayEdit } from "../session/useMayEdit";
import { carryTime } from "../time/carryTime";
import { TopologyIcon } from "../topology/TopologyParts";
import { useNarrowScreen } from "../topology/useNarrowScreen";
import { BusyBox } from "../ui/BusyBox";
import { HelpTip } from "../ui/HelpTip";
import { ScreenBar } from "../ui/ScreenBar";
import { SideSplitter, useSideWidth } from "../ui/SideSplitter";
import { useViewMode } from "../ui/ViewToggle";
import { useZoom } from "../ui/useZoom";
import { ZoomTools } from "../ui/ZoomCanvas";
import { failureWords, NewMapForm } from "./NewMapForm";
import { TopologyMapCanvas, type MapSelection } from "./TopologyMapCanvas";
import { TopologyMapList } from "./TopologyMapList";
import { topologyMapAssistant } from "./TopologyMapScreen.assistant";
import {
  BlockFields,
  BlockPanel,
  LineFields,
  LinePanel,
  MapSummary,
  SuggestionsPanel,
  ZoneFields,
  type MapStates,
} from "./TopologyMapSide";
import {
  acceptSuggestion,
  addBlock,
  addLine,
  addZone,
  blockKinds,
  changeBlock,
  changeLine,
  changeZone,
  dismissSuggestion,
  moveBlock,
  moveZone,
  problemOf,
  removeBlock,
  removeLine,
  removeZone,
  resizeZone,
} from "./topologyMapModel";
import { blockKindWords, dayWords } from "./topologyMapWords";
import { useDraft } from "./useDraft";
import { useTopologyMapView } from "./useTopologyMapView";
import "./topomaps.css";

/** The side panel's width: as it opens, and the narrowest and widest it may be dragged to (VEY-227). */
const sideLimits = { initial: 320, min: 280, max: 760 };

/** How far an arrow key moves the selected block or zone, in map units. */
const arrowStep = 8;

/** What the page tells the person after a save or a refusal. */
interface Notice {
  /** The words. */
  text: string;
  /** Whether it is a failure. */
  failed: boolean;
  /** Whether the map changed on the server since it was read, so Reload is offered. */
  conflict?: boolean;
}

/** The words for leaving with unsaved changes. */
const leaveQuestion = "The map has changes that are not saved. Leave without saving them?";

/**
 * A topology map's own page (ADR 0078), at `/topology/:map`: the map as people keep it, with linked blocks' health
 * and figures live over the shell's range, the dependencies seen that it does not draw, and a side panel for what
 * needs you or the selection. People with Edit on the Topology maps area change it in edit mode, on a draft with
 * Undo, Redo, and Save. On a phone the map is a list by zone.
 *
 * The selection (`?block=`, `?line=`, `?zone=`), the review of suggestions (`?review=1`), and edit mode (`?edit=1`)
 * are in the address, so Back returns to the same view.
 *
 * @returns The screen.
 */
export function TopologyMapScreen() {
  const { map: id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [mode] = useViewMode();
  const mayEdit = useMayEdit("topology-maps");
  const narrow = useNarrowScreen();
  const { data, error, status, reads, reload } = useTopologyMapView(id);
  const draft = useDraft();
  const zoom = useZoom();
  const [sideWidth, setSideWidth, resetSideWidth] = useSideWidth("veyra.topomap.side", sideLimits);
  const [maps, setMaps] = useState<TopologyMapSummary[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [drawing, setDrawing] = useState<{ from: string | null } | null>(null);
  const [newKind, setNewKind] = useState<TopologyMapBlockKind>("service");
  const [creating, setCreating] = useState(false);
  // How many reads had come when Reload was pressed: the draft starts again from the next one, whatever its version.
  const reloadFrom = useRef<number | null>(null);
  // Whether the page itself is closing edit mode, as Save and Cancel do, so leaving it is not asked about again.
  const closing = useRef(false);
  // Whether a save is going on, so a second click cannot send the same version again before the first answers.
  const saving = useRef(false);

  const wantsEdit = params.get("edit") === "1";
  const editing = wantsEdit && mayEdit && !narrow;
  const review = params.get("review") === "1";
  const selection: MapSelection | null = params.get("block")
    ? { kind: "block", id: params.get("block") as string }
    : params.get("line")
      ? { kind: "line", id: params.get("line") as string }
      : params.get("zone") && editing
        ? { kind: "zone", id: params.get("zone") as string }
        : null;
  const dirty = editing && draft.dirty;

  useAssistantPage(topologyMapAssistant, data, id);

  useEffect(() => {
    const controller = new AbortController();

    api.topologyMaps(controller.signal).then(
      (list) => setMaps(list),
      () => setMaps([]),
    );

    return () => controller.abort();
  }, [id]);

  // Leaving with unsaved changes asks first: closing or reloading the tab, and any link of the app.
  useEffect(() => {
    if (!dirty) {
      return undefined;
    }

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    const onClick = (event: MouseEvent) => {
      const anchor = (event.target as Element | null)?.closest?.("a[href]");

      if (anchor && !window.confirm(leaveQuestion)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);

    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty]);

  const mayLeave = useCallback(() => !dirty || window.confirm(leaveQuestion), [dirty]);

  /** Changes the view in the address: what is selected, the review, edit mode; replaced, as a selection is a look. */
  const setView = useCallback(
    (change: Record<string, string | null>, push = false) => {
      setParams(
        (before) => {
          const next = new URLSearchParams(before);

          for (const [key, value] of Object.entries(change)) {
            if (value === null) {
              next.delete(key);
            } else {
              next.set(key, value);
            }
          }

          return next;
        },
        { replace: !push },
      );
    },
    [setParams],
  );

  const select = useCallback(
    (next: MapSelection | null) => {
      setView({
        block: next?.kind === "block" ? next.id : null,
        line: next?.kind === "line" ? next.id : null,
        zone: next?.kind === "zone" ? next.id : null,
        review: null,
      });
    },
    [setView],
  );

  // The draft starts from the map as read when edit mode opens, and goes when it closes.
  const { start } = draft;
  const hasDraft = draft.map !== null;
  const draftDirty = draft.dirty;

  useEffect(() => {
    if (!editing) {
      const closed = closing.current;
      closing.current = false;

      if (!hasDraft) {
        return;
      }

      // Back took ?edit=1 out of the address, and BrowserRouter cannot block it: ask as the other ways out do, and
      // on a no put edit mode back with the draft as it was.
      if (!wantsEdit && draftDirty && !closed && !window.confirm(leaveQuestion)) {
        setView({ edit: "1" }, true);

        return;
      }

      start(null);

      return;
    }

    if (data && !hasDraft && (reloadFrom.current === null || reads > reloadFrom.current)) {
      reloadFrom.current = null;
      start(data.map);
    }
  }, [editing, wantsEdit, data, reads, hasDraft, draftDirty, start, setView]);

  const shown: TopologyMapDocument | null = editing ? draft.map : (data?.map ?? null);
  const states: MapStates = useMemo(
    () => ({
      blocks: new Map((data?.blocks ?? []).map((one) => [one.id, one])),
      lines: new Map((data?.lines ?? []).map((one) => [one.id, one])),
    }),
    [data],
  );

  /** Saves a whole map from the version read, and says how it went. */
  const save = async (map: TopologyMapDocument, done: string): Promise<TopologyMapDocument | null> => {
    if (saving.current) {
      return null;
    }

    const problem = problemOf(map);

    if (problem) {
      setNotice({ text: problem, failed: true });

      return null;
    }

    saving.current = true;
    setBusy(true);
    setNotice(null);

    try {
      const saved = await api.saveTopologyMap(map);
      setNotice({ text: done, failed: false });
      reload();

      return saved;
    } catch (failure) {
      // 409 is only a changed version; anything else, as a name another map has (400), is the server's own words.
      if (failure instanceof ApiError && failure.status === 409) {
        setNotice({
          text: "The map changed since you opened it. Reload it to see the changes, then make yours again.",
          failed: true,
          conflict: true,
        });
      } else {
        setNotice({ text: failureWords(failure), failed: true });
      }

      return null;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const onAddSuggestion = (suggestion: TopologyMapSuggestion) => {
    if (editing) {
      draft.change((map) => acceptSuggestion(map, suggestion));

      return;
    }

    if (data) {
      void save(acceptSuggestion(data.map, suggestion), `${suggestion.fromName} → ${suggestion.toName} is on the map.`);
    }
  };

  const onDismissSuggestion = (suggestion: TopologyMapSuggestion) => {
    if (editing) {
      draft.change((map) => dismissSuggestion(map, suggestion.edge));

      return;
    }

    if (data) {
      void save(
        dismissSuggestion(data.map, suggestion.edge),
        `${suggestion.fromName} → ${suggestion.toName} is no longer suggested for this map.`,
      );
    }
  };

  const onReload = () => {
    setNotice(null);
    reloadFrom.current = reads;
    start(null);
    reload();
  };

  const onSave = async () => {
    if (!draft.map) {
      return;
    }

    const saved = await save(draft.map, "The map is saved.");

    if (saved) {
      closing.current = true;
      start(null);
      setView({ edit: null, zone: null }, true);
    }
  };

  const onCancel = () => {
    if (!mayLeave()) {
      return;
    }

    closing.current = true;
    start(null);
    setNotice(null);
    setDrawing(null);
    setView({ edit: null, zone: null }, true);
  };

  const onDeleteMap = async () => {
    if (!data || !window.confirm(`Delete the map ${data.map.name}? This cannot be undone.`)) {
      return;
    }

    try {
      await api.deleteTopologyMap(data.map.id);
      start(null);
      navigate(carryTime("/topology", params));
    } catch (failure) {
      setNotice({ text: failureWords(failure), failed: true });
    }
  };

  const deleteSelected = () => {
    if (!selection) {
      return;
    }

    draft.change((map) =>
      selection.kind === "block"
        ? removeBlock(map, selection.id)
        : selection.kind === "zone"
          ? removeZone(map, selection.id)
          : removeLine(map, selection.id),
    );
    select(null);
  };

  const onSelect = (next: MapSelection | null) => {
    if (editing && drawing && next?.kind === "block") {
      if (!drawing.from) {
        setDrawing({ from: next.id });
        select(next);

        return;
      }

      const map = draft.map;

      if (map) {
        const added = addLine(map, drawing.from, next.id);

        if ("problem" in added) {
          setNotice({ text: added.problem, failed: true });
        } else {
          draft.change(() => added.map);
          setNotice(null);
          select({ kind: "line", id: added.id });
        }
      }

      setDrawing(null);

      return;
    }

    select(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;

    if (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) {
      return;
    }

    if (event.key === "Escape") {
      setDrawing(null);
      select(null);

      return;
    }

    if (!editing) {
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();

      if (event.shiftKey) {
        draft.redo();
      } else {
        draft.undo();
      }

      return;
    }

    if (!selection) {
      return;
    }

    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      deleteSelected();

      return;
    }

    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-arrowStep, 0],
      ArrowRight: [arrowStep, 0],
      ArrowUp: [0, -arrowStep],
      ArrowDown: [0, arrowStep],
    };
    const move = moves[event.key];

    if (move && selection.kind !== "line") {
      event.preventDefault();
      draft.change((map) =>
        selection.kind === "block"
          ? moveBlock(map, selection.id, move[0], move[1])
          : moveZone(map, selection.id, move[0], move[1]),
      );
    }
  };

  const name = shown?.name ?? data?.map.name ?? "Topology map";
  const trail = [{ label: "Topology", to: carryTime("/topology", params) }, { label: name }];

  if (!data) {
    return (
      <main className="tm-page" data-view={mode}>
        <ScreenBar trail={trail} view />
        {error ? (
          <p className="tm-error" role="alert">
            {status === 404
              ? "There is no such topology map. It may have been deleted."
              : status === 403
                ? "Topology maps need View on the Topology maps area. Ask an Admin for it."
                : `The map could not be read: ${error}`}{" "}
            <Link to={carryTime("/topology", params)}>Topology maps</Link>
          </p>
        ) : (
          <BusyBox message="Reading the topology map…" variant="inline" />
        )}
      </main>
    );
  }

  const critical = data.blocks.filter((one) => one.state === "critical").length;
  const warning = data.blocks.filter((one) => one.state === "warning").length;
  const linked = data.map.blocks.filter((one) => one.link !== null).length;
  const suggestions = data.suggestions.filter((one) => !(draft.map?.dismissed ?? []).includes(one.edge));
  const map = shown ?? data.map;
  const selectedBlock = selection?.kind === "block" ? map.blocks.find((one) => one.id === selection.id) : undefined;
  const selectedLine = selection?.kind === "line" ? map.lines.find((one) => one.id === selection.id) : undefined;
  const selectedZone = selection?.kind === "zone" ? map.zones.find((one) => one.id === selection.id) : undefined;

  return (
    <main className={editing ? "tm-page editing" : "tm-page"} data-view={mode}>
      <ScreenBar trail={trail} view />

      <header className="tm-head" data-assistant-part="head">
        <div className="tm-title">
          <h1>{name}</h1>
          {critical > 0 && <span className="tm-chip critical">{critical} critical</span>}
          {warning > 0 && <span className="tm-chip warning">{warning} warning</span>}
          <HelpTip label="Topology map">
            The architecture as people keep it (ADR 0078). Linked blocks show their health and figures from telemetry
            over the range; the map itself changes only when someone edits it.
          </HelpTip>
          <p className="tm-faint tm-facts">
            {data.map.blocks.length} blocks · {linked} linked
            {data.map.savedAt ? ` · last changed ${dayWords(data.map.savedAt)}` : ""}
            {data.map.savedBy ? ` by ${data.map.savedBy}` : ""}
          </p>
        </div>
        <div className="tm-head-actions">
          {maps.length > 1 && (
            <select
              className="tm-picker"
              aria-label="Open another map"
              value={id}
              onChange={(event) => {
                if (mayLeave()) {
                  start(null);
                  navigate(carryTime(`/topology/${encodeURIComponent(event.target.value)}`, params));
                }
              }}
            >
              {maps.map((one) => (
                <option key={one.id} value={one.id}>
                  {one.name}
                </option>
              ))}
            </select>
          )}
          {mayEdit && (
            <button
              type="button"
              className="tm-button"
              aria-expanded={creating}
              onClick={() => setCreating((open) => !open)}
            >
              + New map
            </button>
          )}
          {mayEdit && !narrow && !editing && (
            <button type="button" className="tm-button primary" onClick={() => setView({ edit: "1" }, true)}>
              Edit
            </button>
          )}
        </div>
        {creating && (
          <div className="tm-dialog" role="dialog" aria-label="New map">
            <NewMapForm onCancel={() => setCreating(false)} mayLeave={mayLeave} />
          </div>
        )}
      </header>

      {((wantsEdit && !editing) || (narrow && mayEdit)) && (
        <p className="tm-faint tm-note-line">
          {narrow
            ? "Editing needs a wider screen than a phone's."
            : "Changing this map needs Edit on the Topology maps area."}
        </p>
      )}

      {suggestions.length > 0 && (
        <div className="tm-banner" data-assistant-part="suggestions">
          <span className="tm-banner-dot" aria-hidden="true" />
          <p>
            <b>
              {suggestions.length} {suggestions.length === 1 ? "dependency" : "dependencies"}
            </b>{" "}
            seen that this map does not draw.
          </p>
          <button
            type="button"
            className="tm-link-button"
            aria-pressed={review}
            onClick={() => setView({ review: review ? null : "1", block: null, line: null, zone: null })}
          >
            Review →
          </button>
          <span className="tm-faint">Nothing is added by itself.</span>
        </div>
      )}

      {notice && (
        <div className={notice.failed ? "tm-notice failed" : "tm-notice"} role={notice.failed ? "alert" : "status"}>
          <span>{notice.text}</span>
          {notice.conflict && (
            <button type="button" className="tm-button" onClick={onReload}>
              Reload
            </button>
          )}
          <button type="button" className="tm-close" aria-label="Close the message" onClick={() => setNotice(null)}>
            <TopologyIcon name="close" size={11} />
          </button>
        </div>
      )}

      {editing && draft.map && (
        <div className="tm-toolbar" role="toolbar" aria-label="Edit the map">
          <select
            aria-label="Kind of the new block"
            value={newKind}
            onChange={(event) => setNewKind(event.target.value as TopologyMapBlockKind)}
          >
            {blockKinds.map((kind) => (
              <option key={kind} value={kind}>
                {blockKindWords[kind]}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="tm-button"
            onClick={() => {
              const current = draft.map;

              if (current) {
                const added = addBlock(current, newKind, `New ${blockKindWords[newKind].toLowerCase()}`);
                draft.change(() => added.map);
                select({ kind: "block", id: added.id });
              }
            }}
          >
            Add block
          </button>
          <button
            type="button"
            className="tm-button"
            onClick={() => {
              const current = draft.map;

              if (current) {
                const added = addZone(current, "New zone");
                draft.change(() => added.map);
                select({ kind: "zone", id: added.id });
              }
            }}
          >
            Add zone
          </button>
          <button
            type="button"
            className="tm-button"
            aria-pressed={drawing !== null}
            onClick={() => setDrawing(drawing ? null : { from: null })}
          >
            Draw line
          </button>
          <button type="button" className="tm-button" disabled={!selection} onClick={deleteSelected}>
            Delete
          </button>
          <span className="tm-toolbar-gap" />
          <button type="button" className="tm-button" disabled={!draft.canUndo} onClick={draft.undo}>
            Undo
          </button>
          <button type="button" className="tm-button" disabled={!draft.canRedo} onClick={draft.redo}>
            Redo
          </button>
          <button
            type="button"
            className="tm-button primary"
            disabled={busy || !draft.dirty}
            onClick={() => void onSave()}
          >
            Save
          </button>
          <button type="button" className="tm-button" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="tm-button danger" onClick={() => void onDeleteMap()}>
            Delete map
          </button>
          {drawing && (
            <span className="tm-faint" role="status">
              {drawing.from ? "Now select the block it goes to." : "Select the block the line starts from."}
            </span>
          )}
        </div>
      )}

      <div className="tm-body" style={{ "--tm-side-width": `${sideWidth}px` } as CSSProperties}>
        {narrow ? (
          <TopologyMapList map={map} states={states} selection={selection} onSelect={select} />
        ) : (
          <section className="tm-canvas" aria-label="Topology map" data-assistant-part="map" onKeyDown={onKeyDown}>
            <TopologyMapCanvas
              map={map}
              blocks={states.blocks}
              lines={states.lines}
              selection={selection}
              editing={editing}
              drawingFrom={drawing?.from ?? null}
              zoom={zoom}
              onSelect={onSelect}
              onMoveBlock={(block, dx, dy) => draft.change((now) => moveBlock(now, block, dx, dy))}
              onMoveZone={(zone, dx, dy) => draft.change((now) => moveZone(now, zone, dx, dy))}
              onResizeZone={(zone, width, height) => draft.change((now) => resizeZone(now, zone, width, height))}
            />
            <div className="tm-foot">
              <ul className="tm-legend" aria-label="What the lines mean">
                <li>
                  <span className="tm-key seen" /> Linked: calls seen
                </li>
                <li>
                  <span className="tm-key failing" /> Failing
                </li>
                <li>
                  <span className="tm-key drawn" /> Drawn only
                </li>
                <li>Faded: quiet 7 days</li>
              </ul>
              <ZoomTools zoom={zoom} />
            </div>
          </section>
        )}

        <SideSplitter
          label="Resize the side panel"
          className="tm-splitter"
          width={sideWidth}
          min={sideLimits.min}
          max={sideLimits.max}
          onWidth={setSideWidth}
          onReset={resetSideWidth}
        />

        <aside className="tm-side" aria-label={selection ? "Selected" : review ? "Suggestions" : "Map summary"}>
          {review ? (
            <SuggestionsPanel
              suggestions={suggestions}
              mayEdit={mayEdit}
              busy={busy}
              onAdd={onAddSuggestion}
              onDismiss={onDismissSuggestion}
              onClose={() => setView({ review: null })}
            />
          ) : editing && selectedBlock ? (
            <BlockFields
              map={map}
              block={selectedBlock}
              onChange={(change) => draft.change((now) => changeBlock(now, selectedBlock.id, change))}
              onDelete={deleteSelected}
            />
          ) : editing && selectedZone ? (
            <ZoneFields
              zone={selectedZone}
              onChange={(change) => draft.change((now) => changeZone(now, selectedZone.id, change))}
              onDelete={deleteSelected}
            />
          ) : editing && selectedLine ? (
            <LineFields
              line={selectedLine}
              onChange={(change) => draft.change((now) => changeLine(now, selectedLine.id, change))}
              onDelete={deleteSelected}
            />
          ) : editing ? (
            <section className="tm-side-part" data-assistant-part="side">
              <h2 className="tm-side-title">
                Editing
                <HelpTip label="Editing">
                  Changes stay in a draft until Save. Undo and Redo step through them; Cancel drops them.
                </HelpTip>
              </h2>
              <p className="tm-faint">
                Select a block, a zone's name, or a line to change it. Drag to move; the arrow keys move the selected
                one by {arrowStep}, Delete takes it off, and Escape lets it go.
              </p>
            </section>
          ) : selectedBlock ? (
            <BlockPanel
              map={map}
              block={selectedBlock}
              states={states}
              onClose={() => select(null)}
              onSelectLine={(line) => select({ kind: "line", id: line })}
            />
          ) : selectedLine ? (
            <LinePanel map={map} line={selectedLine} states={states} onClose={() => select(null)} />
          ) : (
            <MapSummary map={map} states={states} onSelectBlock={(block) => select({ kind: "block", id: block })} />
          )}
        </aside>
      </div>
    </main>
  );
}
