import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";

import { api, ApiError } from "../api/client";
import type {
  TopologyMapBlockKind,
  TopologyMapDocument,
  TopologyMapMatch,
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
import { canvasPad, TopologyMapCanvas, type MapSelection } from "./TopologyMapCanvas";
import {
  FindBox,
  MapContextMenu,
  MiniMap,
  Picture,
  SelectionTools,
  ToolMenu,
  ShortcutSheet,
  type MapAction,
  type MenuAt,
} from "./TopologyMapEditTools";
import { TopologyMapList } from "./TopologyMapList";
import { topologyMapAssistant } from "./TopologyMapScreen.assistant";
import {
  BlockFields,
  BlockPanel,
  LineFields,
  LinePanel,
  DetectPanel,
  MapSummary,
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
  offered,
  problemOf,
  removeBlock,
  removeLine,
  removeZone,
} from "./topologyMapModel";
import {
  alignItems,
  copyItems,
  distributeItems,
  fitZone,
  moveItems,
  noneSelected,
  pasteItems,
  putInZone,
  resizeBlock,
  sameSize,
  setZoneRect,
  sizeOf,
  type Copied,
  type Picked,
} from "./topologyMapTools";
import { blockKindWords, dayWords } from "./topologyMapWords";
import { arrange, groupBlocks, type Arrangement, type Grouping } from "./topologyMapArrange";
import { acceptAll, checkMap, linkable, linkMatches, missingEnds, seenLines } from "./topologyMapDetect";
import { useDraft } from "./useDraft";
import { useTopologyMapView } from "./useTopologyMapView";
import "./topomaps.css";

/** The side panel's width: as it opens, and the narrowest and widest it may be dragged to (VEY-227). */
const sideLimits = { initial: 320, min: 280, max: 760 };

/** How far an arrow key moves the selected block or zone, in map units. */
const arrowStep = 8;

/** The words for each grouping, as the Group menu and the preview say them. */
const groupWords: Record<Grouping, string> = {
  system: "system",
  tier: "tier",
  clusters: "call clusters",
  host: "host",
  environment: "environment",
};

/** What each grouping makes zones from, under its words in the Group menu. */
const groupHints: Record<Grouping, string> = {
  system: "A zone per system the blocks are put in",
  tier: "Users and outside, edge, services, data",
  clusters: "Blocks that call one another",
  host: "The machine each block runs on",
  environment: "Production, staging, and the rest",
};

/** What each arrangement does, under its words in the Arrange menu. */
const arrangeHints: Record<Arrangement, string> = {
  flow: "Callers left of what they call, zones too",
  grid: "Rows, about as many as columns",
  tidy: "Snap to the grid and pull cards apart",
};

/** The words for each arrangement. */
const arrangeWords: Record<Arrangement, string> = {
  flow: "Flow, by calls",
  grid: "Grid",
  tidy: "Tidy",
};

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
  // More than one item selected in edit mode; one item is in the address instead (ADR 0080).
  const [multi, setMulti] = useState<Picked | null>(null);
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const [finding, setFinding] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [mini, setMini] = useState(false);
  const [inView, setInView] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  // What was copied, and how many times it was pasted, so each paste lands a step further from the originals.
  const copied = useRef<{ items: Copied; pasted: number } | null>(null);
  const [mayPaste, setMayPaste] = useState(false);
  // Group or Arrange shown before it is applied (ADR 0080), and whether the map as it was is shown instead.
  const [preview, setPreview] = useState<{ map: TopologyMapDocument; words: string } | null>(null);
  const [before, setBefore] = useState(false);
  const canvasRef = useRef<HTMLElement | null>(null);
  // The dependency map block a suggestion just drew a line to in edit mode: the card linked to it is scrolled into view.
  const reveal = useRef<string | null>(null);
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
  // What is selected, without what the draft no longer has, as after an Undo; one item in the address wins, as after
  // Back.
  const present = (list: string[], items: { id: string }[] | undefined) =>
    list.filter((id) => (items ?? []).some((one) => one.id === id));
  const kept: Picked | null =
    editing && multi && !selection
      ? {
          blocks: present(multi.blocks, draft.map?.blocks),
          zones: present(multi.zones, draft.map?.zones),
          lines: present(multi.lines, draft.map?.lines),
        }
      : null;
  const picked: Picked =
    kept && sizeOf(kept) > 1
      ? kept
      : kept && sizeOf(kept) === 1
        ? kept
        : selection
          ? {
              ...noneSelected,
              [selection.kind === "block" ? "blocks" : selection.kind === "zone" ? "zones" : "lines"]: [selection.id],
            }
          : noneSelected;
  const many = sizeOf(picked) > 1;

  useAssistantPage(topologyMapAssistant, data, id);

  // A block added from a suggestion is brought into view once its card is drawn.
  useEffect(() => {
    const wanted = reveal.current;
    const block = wanted ? draft.map?.blocks.find((one) => one.link === wanted) : undefined;

    // Asked once: the change that set it is the one this effect follows.
    reveal.current = null;

    if (block) {
      document
        .querySelector(`.tm-canvas [data-block="${CSS.escape(block.id)}"]`)
        ?.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "smooth" });
    }
  }, [draft.map]);

  // The minimap follows the part of the map in view as the canvas scrolls or zooms.
  useEffect(() => {
    const box = mini ? canvasRef.current?.querySelector<HTMLElement>(".zc-view") : null;

    if (!box) {
      return undefined;
    }

    const measure = () => {
      const scale = zoom.zoom || 1;
      setInView({
        x: box.scrollLeft / scale - canvasPad,
        y: box.scrollTop / scale - canvasPad,
        width: box.clientWidth / scale,
        height: box.clientHeight / scale,
      });
    };

    measure();
    box.addEventListener("scroll", measure);
    window.addEventListener("resize", measure);

    return () => {
      box.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [mini, zoom.zoom]);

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

  /** Selects any number of items: one goes in the address as ever, more are kept on the page while editing. */
  const setPicked = (next: Picked) => {
    if (sizeOf(next) > 1) {
      setMulti(next);
      select(null);

      return;
    }

    setMulti(null);
    const block = next.blocks[0];
    const zone = next.zones[0];
    const line = next.lines[0];
    select(
      block
        ? { kind: "block", id: block }
        : zone
          ? { kind: "zone", id: zone }
          : line
            ? { kind: "line", id: line }
            : null,
    );
  };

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
      // In edit mode it joins the draft: it leaves the list, the page says so, and its block is scrolled into view, as
      // the zoom holds still while editing and a new block may land outside what is shown (ADR 0075).
      draft.change((map) => acceptSuggestion(map, suggestion));
      setNotice({ text: `${suggestion.fromName} → ${suggestion.toName} is drawn. Save keeps it.`, failed: false });
      reveal.current = suggestion.to;

      return;
    }

    if (data) {
      void save(acceptSuggestion(data.map, suggestion), `${suggestion.fromName} → ${suggestion.toName} is on the map.`);
    }
  };

  // Undo and Redo also clear a notice about the draft, as what it said may no longer hold.
  const undo = () => {
    setNotice(null);
    draft.undo();
  };
  const redo = () => {
    setNotice(null);
    draft.redo();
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

  const onAddAll = (list: TopologyMapSuggestion[]) => {
    const words = `${list.length} ${list.length === 1 ? "dependency" : "dependencies"}`;

    if (editing) {
      draft.change((map) => acceptAll(map, list));
      setNotice({ text: `${words} drawn. Save keeps them.`, failed: false });

      return;
    }

    if (data) {
      void save(acceptAll(data.map, list), `${words} are on the map.`);
    }
  };

  const onLink = (list: TopologyMapMatch[]) => {
    const words = `${list.length} ${list.length === 1 ? "block is" : "blocks are"} linked`;

    if (editing) {
      draft.change((map) => linkMatches(map, list));
      setNotice({ text: `${words}. Save keeps ${list.length === 1 ? "it" : "them"}.`, failed: false });

      return;
    }

    if (data) {
      void save(linkMatches(data.map, list), `${words}.`);
    }
  };

  const onShow = (found: Picked) => {
    if (editing) {
      setPicked(found);

      return;
    }

    const block = found.blocks[0];
    const line = found.lines[0];
    select(block ? { kind: "block", id: block } : line ? { kind: "line", id: line } : null);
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
      setMulti(null);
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
    setMulti(null);
    setPreview(null);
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
    if (sizeOf(picked) === 0) {
      return;
    }

    const gone = picked;
    draft.change((map) => {
      let next = map;

      for (const line of gone.lines) {
        next = removeLine(next, line);
      }

      for (const block of gone.blocks) {
        next = removeBlock(next, block);
      }

      for (const zone of gone.zones) {
        next = removeZone(next, zone);
      }

      return next;
    });
    setPicked(noneSelected);
  };

  /** Adds an item to the selection, or takes it out if it is in it (Shift or Ctrl and a click). */
  const toggle = (item: MapSelection) => {
    const key = item.kind === "block" ? "blocks" : item.kind === "zone" ? "zones" : "lines";
    const now = picked[key];
    setPicked({ ...picked, [key]: now.includes(item.id) ? now.filter((one) => one !== item.id) : [...now, item.id] });
  };

  const onSelect = (next: MapSelection | null, adding = false) => {
    if (editing && !drawing && adding && next) {
      toggle(next);

      return;
    }

    setMulti(null);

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

  /** Brings a block's card into view, as the zoom holds still while editing (ADR 0075). */
  const bringIntoView = (block: string) => {
    requestAnimationFrame(() =>
      canvasRef.current
        ?.querySelector(`[data-block="${CSS.escape(block)}"]`)
        ?.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "smooth" }),
    );
  };

  /** Pastes what was copied a step further from the originals each time, and selects the copies. */
  const paste = (items: Copied, offsetBy: number) => {
    const current = draft.map;

    if (!current) {
      return;
    }

    const done = pasteItems(current, items, { x: 24 * offsetBy, y: 24 * offsetBy });
    draft.change(() => done.map);
    setPicked(done.pasted);
  };

  /** Does what the selection strip, the right-click menu, or a shortcut asks, as one step of Undo. */
  const runAction = (action: MapAction) => {
    const current = draft.map;

    if (!current) {
      return;
    }

    const now = picked;
    const aligns: Record<string, "left" | "center" | "right" | "top" | "middle" | "bottom"> = {
      "align-left": "left",
      "align-center": "center",
      "align-right": "right",
      "align-top": "top",
      "align-middle": "middle",
      "align-bottom": "bottom",
    };
    const how = aligns[action];

    if (how) {
      draft.change((map) => alignItems(map, now, how));

      return;
    }

    switch (action) {
      case "distribute-horizontal":
      case "distribute-vertical":
        draft.change((map) =>
          distributeItems(map, now, action === "distribute-horizontal" ? "horizontal" : "vertical"),
        );
        break;
      case "same-size":
        draft.change((map) => sameSize(map, now));
        break;
      case "put-in-zone": {
        const made = putInZone(current, now, "New zone");
        draft.change(() => made.map);
        setPicked({ ...noneSelected, zones: [made.id] });
        setNotice({ text: "A zone is made around them. Name it on the right.", failed: false });
        break;
      }
      case "fit-zone":
        for (const zone of now.zones) {
          draft.change((map) => fitZone(map, zone));
        }
        break;
      case "select-contents": {
        const zones = new Set(now.zones);
        setPicked({
          ...noneSelected,
          blocks: current.blocks.filter((one) => one.zone && zones.has(one.zone)).map((one) => one.id),
          zones: current.zones.filter((one) => one.parent && zones.has(one.parent)).map((one) => one.id),
        });
        break;
      }
      case "neighbours": {
        const block = current.blocks.find((one) => one.id === now.blocks[0]);
        const near = block?.link
          ? (data?.suggestions.filter(
              (one) =>
                !(current.dismissed ?? []).includes(one.edge) &&
                offered(current, one) &&
                ((one.from === block.link && one.toBlock === null) ||
                  (one.to === block.link && one.fromBlock === null)),
            ) ?? [])
          : [];

        if (near.length === 0) {
          setNotice({ text: "Nothing it calls or that calls it is missing from the map.", failed: false });
          break;
        }

        draft.change((map) => near.reduce((next, one) => acceptSuggestion(next, one), map));
        setNotice({
          text: `${near.length} ${near.length === 1 ? "neighbour is" : "neighbours are"} drawn beside ${block?.name}. Save keeps ${near.length === 1 ? "it" : "them"}.`,
          failed: false,
        });
        break;
      }
      case "duplicate":
        paste(copyItems(current, now), 1);
        break;
      case "copy":
        copied.current = { items: copyItems(current, now), pasted: 0 };
        setMayPaste(true);
        break;
      case "paste":
        if (copied.current) {
          copied.current.pasted += 1;
          paste(copied.current.items, copied.current.pasted);
        }
        break;
      case "pin":
      case "unpin": {
        const blocks = new Set(now.blocks);
        draft.change((map) => ({
          ...map,
          blocks: map.blocks.map((one) => (blocks.has(one.id) ? { ...one, pinned: action === "pin" } : one)),
        }));
        break;
      }
      case "delete":
        deleteSelected();
        break;
      case "select-all":
        setPicked({
          ...noneSelected,
          blocks: current.blocks.map((one) => one.id),
          zones: current.zones.map((one) => one.id),
        });
        break;
      case "add-block": {
        const added = addBlock(current, newKind, `New ${blockKindWords[newKind].toLowerCase()}`);
        draft.change(() => added.map);
        select({ kind: "block", id: added.id });
        bringIntoView(added.id);
        break;
      }
      case "add-zone": {
        const added = addZone(current, "New zone");
        draft.change(() => added.map);
        select({ kind: "zone", id: added.id });
        break;
      }
      default:
        break;
    }
  };

  /** Shows what Group or Arrange would make, on the selection when it holds two blocks or more, else the whole map. */
  const previewOf = (what: { group: Grouping } | { arrange: Arrangement }) => {
    const current = draft.map;

    if (!current) {
      return;
    }

    const scope = picked.blocks.length + picked.zones.length > 1 ? picked : null;
    const whom = scope ? `the ${sizeOf(scope)} selected` : "the whole map";
    const made =
      "group" in what ? groupBlocks(current, states.blocks, what.group, scope) : arrange(current, what.arrange, scope);
    const words =
      "group" in what ? `Group ${whom} by ${groupWords[what.group]}` : `Arrange ${whom}: ${arrangeWords[what.arrange]}`;

    if (made === current || JSON.stringify(made) === JSON.stringify(current)) {
      setNotice({
        text: "group" in what ? `No block has a ${groupWords[what.group]} to group by.` : "It is arranged so already.",
        failed: false,
      });

      return;
    }

    setMenu(null);
    setBefore(false);
    setPreview({ map: made, words });
  };

  const applyPreview = () => {
    if (preview) {
      const made = preview.map;
      draft.change(() => made);
      setNotice({ text: `${preview.words} is applied. Undo takes it back.`, failed: false });
    }

    setPreview(null);
  };

  const closeMenu = useCallback(() => setMenu(null), []);

  const onMenu = (target: MapSelection | null, at: { x: number; y: number }) => {
    if (target && target.kind !== "line" && !picked[target.kind === "block" ? "blocks" : "zones"].includes(target.id)) {
      setPicked({ ...noneSelected, [target.kind === "block" ? "blocks" : "zones"]: [target.id] });
    }

    setMenu({ target: target && target.kind !== "line" ? { kind: target.kind, id: target.id } : null, ...at });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;

    if (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) {
      return;
    }

    if (preview) {
      if (event.key === "Escape") {
        setPreview(null);
      }

      return;
    }

    if (event.key === "Escape") {
      setDrawing(null);
      setPicked(noneSelected);

      return;
    }

    const command = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    if (command && key === "f") {
      event.preventDefault();
      setFinding(true);

      return;
    }

    if (event.key === "?") {
      event.preventDefault();
      setSheet(true);

      return;
    }

    if (!editing || !draft.map) {
      return;
    }

    const shortcut: Record<string, MapAction> = { c: "copy", v: "paste", d: "duplicate", g: "put-in-zone" };

    if (command && shortcut[key] && !event.shiftKey) {
      event.preventDefault();
      runAction(shortcut[key]);

      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      setPicked({
        ...noneSelected,
        blocks: draft.map.blocks.map((one) => one.id),
        zones: draft.map.zones.map((one) => one.id),
      });

      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();

      if (event.shiftKey) {
        redo();
      } else {
        undo();
      }

      return;
    }

    if (sizeOf(picked) === 0) {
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

    if (move && picked.blocks.length + picked.zones.length > 0) {
      event.preventDefault();
      // Shift moves a whole grid step further, for a long way.
      const step = event.shiftKey ? 5 : 1;
      const moving = picked;
      draft.change((map) => moveItems(map, moving, move[0] * step, move[1] * step));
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
  // In edit mode the list follows the draft: what it dismissed or drew, or whose block on the map it deleted, is not
  // offered.
  const suggestions = data.suggestions.filter(
    (one) => !(draft.map?.dismissed ?? []).includes(one.edge) && !(draft.map && !offered(draft.map, one)),
  );
  const map = shown ?? data.map;
  const seen = seenLines(map, suggestions);
  const missing = missingEnds(map, suggestions);
  const matches = linkable(map, data.matches);
  const detected = seen.length + missing.length + matches.length;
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
          {maps.length > 1 && !editing && (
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
          {mayEdit && !editing && (
            <button
              type="button"
              className="tm-button"
              aria-expanded={creating}
              onClick={() => setCreating((open) => !open)}
            >
              + New map
            </button>
          )}
          {editing && (
            <>
              <span className="tm-tool-run" role="group" aria-label="History">
                <button
                  type="button"
                  className="tm-tool"
                  aria-label="Undo"
                  title="Undo (Ctrl+Z)"
                  disabled={preview !== null || !draft.canUndo}
                  onClick={undo}
                >
                  <Picture name="undo" />
                </button>
                <button
                  type="button"
                  className="tm-tool"
                  aria-label="Redo"
                  title="Redo (Ctrl+Shift+Z)"
                  disabled={preview !== null || !draft.canRedo}
                  onClick={redo}
                >
                  <Picture name="redo" />
                </button>
              </span>
              <button type="button" className="tm-button danger" onClick={() => void onDeleteMap()}>
                Delete map
              </button>
              <button type="button" className="tm-button" onClick={onCancel}>
                Cancel
              </button>
              <button
                type="button"
                className="tm-button primary"
                disabled={preview !== null || busy || !draft.dirty}
                onClick={() => void onSave()}
              >
                Save
              </button>
            </>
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

      {detected > 0 && (
        <div className="tm-banner" data-assistant-part="suggestions">
          <span className="tm-banner-dot" aria-hidden="true" />
          <p>
            {seen.length + missing.length > 0 && (
              <>
                <b>
                  {seen.length + missing.length} {seen.length + missing.length === 1 ? "dependency" : "dependencies"}
                </b>{" "}
                seen that this map does not draw
                {matches.length > 0 ? "; " : "."}
              </>
            )}
            {matches.length > 0 && (
              <>
                <b>
                  {matches.length} {matches.length === 1 ? "block" : "blocks"}
                </b>{" "}
                {seen.length + missing.length > 0 ? "to link." : "drawn only that can be linked."}
              </>
            )}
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
        <div className={preview ? "tm-editbar previewing" : "tm-editbar"} role="toolbar" aria-label="Edit the map">
          {preview ? (
            <div className="tm-preview" role="region" aria-label="Preview">
              <span className="tm-preview-dot" aria-hidden="true" />
              <b>{preview.words}</b>
              <span className="tm-faint">Pinned blocks stay. Nothing changes until Apply.</span>
              <span className="tm-bar-end">
                <span className="tm-segments" role="group" aria-label="Show">
                  <button type="button" aria-pressed={before} onClick={() => setBefore(true)}>
                    Before
                  </button>
                  <button type="button" aria-pressed={!before} onClick={() => setBefore(false)}>
                    After
                  </button>
                </span>
                <button type="button" className="tm-button" onClick={() => setPreview(null)}>
                  Cancel
                </button>
                <button type="button" className="tm-button primary" onClick={applyPreview}>
                  Apply
                </button>
              </span>
            </div>
          ) : (
            <>
              <span className="tm-bar-group" role="group" aria-label="Add">
                <ToolMenu
                  label="Block"
                  picture="block"
                  items={blockKinds.map((kind) => ({ id: kind, label: blockKindWords[kind] }))}
                  onPick={(kind) => {
                    setNewKind(kind as TopologyMapBlockKind);
                    const current = draft.map;

                    if (current) {
                      const added = addBlock(
                        current,
                        kind as TopologyMapBlockKind,
                        `New ${blockKindWords[kind as TopologyMapBlockKind].toLowerCase()}`,
                      );
                      draft.change(() => added.map);
                      select({ kind: "block", id: added.id });
                      bringIntoView(added.id);
                    }
                  }}
                />
                <button type="button" className="tm-bar-button" onClick={() => runAction("add-zone")}>
                  <Picture name="zone" />
                  Zone
                </button>
                <button
                  type="button"
                  className="tm-bar-button"
                  aria-pressed={drawing !== null}
                  title="Draw a line: select the block it starts from, then the one it goes to"
                  onClick={() => setDrawing(drawing ? null : { from: null })}
                >
                  <Picture name="line" />
                  Line
                </button>
              </span>
              <span className="tm-bar-group" role="group" aria-label="Lay out">
                <ToolMenu
                  label="Group"
                  picture="group"
                  items={(Object.keys(groupWords) as Grouping[]).map((one) => ({
                    id: one,
                    label: `By ${groupWords[one]}`,
                    hint: groupHints[one],
                  }))}
                  onPick={(one) => previewOf({ group: one as Grouping })}
                />
                <ToolMenu
                  label="Arrange"
                  picture="arrange"
                  items={(Object.keys(arrangeWords) as Arrangement[]).map((one) => ({
                    id: one,
                    label: arrangeWords[one],
                    hint: arrangeHints[one],
                  }))}
                  onPick={(one) => previewOf({ arrange: one as Arrangement })}
                />
                <button
                  type="button"
                  className="tm-bar-button"
                  aria-pressed={review}
                  onClick={() => setView({ review: review ? null : "1", block: null, line: null, zone: null })}
                >
                  <Picture name="detect" />
                  Detect
                  {detected > 0 && <span className="tm-bar-count">{detected}</span>}
                </button>
              </span>
              {drawing ? (
                <div className="tm-selection" role="status">
                  <span className="tm-selection-count">Drawing a line</span>
                  <span className="tm-faint">
                    {drawing.from ? "Now select the block it goes to." : "Select the block the line starts from."}
                  </span>
                </div>
              ) : (
                <SelectionTools map={draft.map} picked={picked} mayPaste={mayPaste} onAction={runAction} />
              )}
              <span className="tm-bar-end">
                <button
                  type="button"
                  className="tm-tool"
                  aria-label="Shortcuts"
                  title="Shortcuts (?)"
                  onClick={() => setSheet(true)}
                >
                  <Picture name="keys" />
                </button>
              </span>
            </>
          )}
        </div>
      )}

      <div className="tm-body" style={{ "--tm-side-width": `${sideWidth}px` } as CSSProperties}>
        {narrow ? (
          <TopologyMapList map={map} states={states} selection={selection} onSelect={select} />
        ) : (
          <section
            ref={canvasRef}
            className="tm-canvas"
            aria-label="Topology map"
            data-assistant-part="map"
            onKeyDown={onKeyDown}
          >
            {finding && (
              <FindBox
                map={map}
                onFound={(block) => {
                  setPicked({ ...noneSelected, blocks: [block] });
                  bringIntoView(block);
                }}
                onClose={() => setFinding(false)}
              />
            )}
            <TopologyMapCanvas
              map={preview && !before ? preview.map : map}
              blocks={states.blocks}
              lines={states.lines}
              picked={preview ? noneSelected : picked}
              editing={editing && !preview}
              drawing={drawing !== null}
              drawingFrom={drawing?.from ?? null}
              zoom={zoom}
              onSelect={onSelect}
              onSelectBox={(caught, adding) =>
                setPicked(
                  adding
                    ? {
                        blocks: [...new Set([...picked.blocks, ...caught.blocks])],
                        zones: [...new Set([...picked.zones, ...caught.zones])],
                        lines: picked.lines,
                      }
                    : caught,
                )
              }
              onMove={(moving, dx, dy) => draft.change((now) => moveItems(now, moving, dx, dy))}
              onResize={(kind, item, rect) =>
                draft.change((now) => (kind === "block" ? resizeBlock(now, item, rect) : setZoneRect(now, item, rect)))
              }
              onMenu={onMenu}
              seen={seen}
              onKeepSeen={onAddSuggestion}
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
              {mini && (
                <MiniMap
                  map={map}
                  picked={picked}
                  view={inView}
                  onGo={(point) => {
                    const box = canvasRef.current?.querySelector<HTMLElement>(".zc-view");
                    const scale = zoom.zoom || 1;

                    box?.scrollTo({
                      left: (point.x + canvasPad) * scale - box.clientWidth / 2,
                      top: (point.y + canvasPad) * scale - box.clientHeight / 2,
                    });
                  }}
                />
              )}
              <span className="tm-foot-tools">
                <button
                  type="button"
                  className="tm-button"
                  aria-pressed={finding}
                  title="Find a block (Ctrl+F)"
                  onClick={() => setFinding((open) => !open)}
                >
                  Find
                </button>
                <button
                  type="button"
                  className="tm-button"
                  aria-pressed={mini}
                  onClick={() => setMini((open) => !open)}
                >
                  Minimap
                </button>
                <ZoomTools zoom={zoom} />
              </span>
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
            <DetectPanel
              map={map}
              seen={seen}
              missing={missing}
              matches={matches}
              findings={checkMap(map, states)}
              mayEdit={mayEdit}
              busy={busy}
              onAdd={onAddSuggestion}
              onAddAll={onAddAll}
              onDismiss={onDismissSuggestion}
              onLink={onLink}
              onShow={onShow}
              onClose={() => setView({ review: null })}
            />
          ) : editing && many ? (
            <section className="tm-side-part" data-assistant-part="side" aria-label="Selected">
              <h2 className="tm-side-title">{sizeOf(picked)} selected</h2>
              <p className="tm-faint">
                {picked.blocks.length} {picked.blocks.length === 1 ? "block" : "blocks"}, {picked.zones.length}{" "}
                {picked.zones.length === 1 ? "zone" : "zones"}, {picked.lines.length}{" "}
                {picked.lines.length === 1 ? "line" : "lines"}. Drag one to move them all; the arrows move them too.
              </p>
              <button type="button" className="tm-button danger" onClick={deleteSelected}>
                Delete {sizeOf(picked)}
              </button>
            </section>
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
                Select a block, a zone's name, or a line to change it. Shift or Ctrl adds to the selection, and a box
                dragged on empty space selects what it catches. Drag to move what is selected; it snaps to the grid and
                to other blocks, Alt not. A single block or zone has handles to resize it. The arrow keys move by{" "}
                {arrowStep}, Delete takes it off, and Escape lets it go.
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

      {menu && editing && draft.map && (
        <MapContextMenu
          at={menu}
          picked={picked}
          mayPaste={mayPaste}
          linked={Boolean(menu.target && draft.map.blocks.find((one) => one.id === menu.target?.id)?.link)}
          pinned={Boolean(menu.target && draft.map.blocks.find((one) => one.id === menu.target?.id)?.pinned)}
          onAction={runAction}
          onClose={closeMenu}
        />
      )}
      {sheet && <ShortcutSheet editing={editing} onClose={() => setSheet(false)} />}
    </main>
  );
}
