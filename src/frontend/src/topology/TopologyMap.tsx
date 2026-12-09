import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";

import { api, ApiError } from "../api/client";
import type {
  Topology,
  TopologyCatalog,
  TopologyDeclaredEdge,
  TopologyHiddenNode,
  TopologyLayout,
  TopologySize,
} from "../api/types";
import { useShell } from "../app/shellContext";
import { badgesOf, nodeOfAlert, type Badge } from "../city/iso";
import { useIsAdmin } from "../session/useIsAdmin";
import { HelpTip } from "../ui/HelpTip";
import { useZoom } from "../ui/useZoom";
import { ZoomCanvas, ZoomTools } from "../ui/ZoomCanvas";
import { arrange, rearrange, type Rearrangement } from "./arrangement";
import { arrangeCatalog } from "./topologyArrange";
import {
  addDependency,
  applyCatalog,
  declaredEdge,
  keptSize,
  removeEdge,
  sameEdge,
  setNode,
  setNodes,
  sizeAll,
} from "./topologyCatalog";
import { TopologyEditBar, type EditTool } from "./TopologyEditBar";
import { TopologyEditSide, type EditDialog, type EditSelection } from "./TopologyEditSide";
import { edgeLabel, edgeSentence, kindWord, nodeFigures } from "./topologyFormat";
import {
  groupIdOf,
  groupOf,
  layoutMap,
  type Box,
  type GroupBy,
  type MapLayout,
  type PlacedFrame,
  type PlacedNode,
} from "./topologyLayout";
import {
  EdgeLine,
  EdgePill,
  edgeTone,
  FrameBox,
  Markers,
  markerIds,
  NodeCard,
  TopologyIcon,
  type CardBadge,
} from "./TopologyParts";
import { TopologyChanges } from "./TopologyChanges";
import { TopologyGroupSide } from "./TopologyGroupSide";
import { TopologyLayoutMenu } from "./TopologyLayoutMenu";
import { placeBlocks, withLayout } from "./topologyLayoutMode";
import { TopologySide } from "./TopologySide";
import { FlowDetails } from "./TopologyDetails";
import { useGroupBy } from "./useGroupBy";
import { useTopology } from "./useTopology";
import { useNarrowScreen, useTopologyEdit } from "./useTopologyEdit";
import "./topology.css";

/** The groupings the map offers: the systems people made, the hosts, and the environments. */
const groupings: { value: GroupBy; label: string }[] = [
  { value: "system", label: "system" },
  { value: "host", label: "host" },
  { value: "environment", label: "environment" },
];

/** How far the pointer moves, in map units, before a press on a block becomes a drag. */
const dragThreshold = 4;

/** How far an arrow key moves a block in edit mode, in map units; with Shift, a finer step. */
const arrowStep = 10;

/** A place on the map, in map units. */
interface Point {
  /** From the left. */
  x: number;
  /** From the top. */
  y: number;
}

/** A block being dragged in edit mode, with the other selected blocks it carries along (VEY-169). */
interface Drag {
  /** The node ID of the block the pointer went down on. */
  id: string;
  /** Where the pointer went down. */
  start: Point;
  /** Every block that moves, the pressed one first, each with where it was then. */
  blocks: { id: string; origin: Point }[];
  /** How far they have moved, in map units, kept so no block goes past the map's top or left edge. */
  by: Point;
  /** Whether the pointer moved far enough to count as a drag rather than a click. */
  moved: boolean;
  /** What is selected once it is let go: the group whose heading was dragged, else the blocks moved. */
  then?: EditSelection;
  /** The group whose heading was dragged, with its box then (VEY-224); its blocks move with it. */
  group?: { id: string; origin: Box };
}

/**
 * What a drag or a resize changes in the arrangement while it goes on and when it is let go (VEY-224).
 *
 * @param drag - The drag, if any.
 * @param resize - The resize, if any.
 * @returns The change, or null when neither moves anything.
 */
function dragChange(drag: Drag | null, resize: Resize | null): Rearrangement | null {
  if (drag?.moved && drag.group) {
    const { id, origin } = drag.group;

    return { groups: new Map([[id, { ...origin, x: origin.x + drag.by.x, y: origin.y + drag.by.y }]]) };
  }

  if (drag?.moved) {
    return { blocks: dragPlaces(drag) };
  }

  if (resize?.group) {
    const { id, origin } = resize.group;

    return {
      groups: new Map([[id, { ...origin, width: origin.width + resize.by.x, height: origin.height + resize.by.y }]]),
    };
  }

  return null;
}

/**
 * Where the dragged blocks are now: each one's place before the drag moved by the drag.
 *
 * @param drag - The drag.
 * @returns The places by node ID.
 */
function dragPlaces(drag: Drag): Map<string, Point> {
  return new Map(
    drag.blocks.map((one) => [
      one.id,
      { x: Math.round(one.origin.x + drag.by.x), y: Math.round(one.origin.y + drag.by.y) },
    ]),
  );
}

/**
 * Moves blocks by the same amount, stopping at the map's top and left edges so the group keeps its shape.
 *
 * @param origins - Where each block is.
 * @param by - How far to move them.
 * @returns The move that can be made.
 */
function keptMove(origins: Point[], by: Point): Point {
  const left = Math.min(...origins.map((one) => one.x));
  const top = Math.min(...origins.map((one) => one.y));

  return { x: Math.max(-left, by.x), y: Math.max(-top, by.y) };
}

/** A corner being dragged in edit mode, which resizes the selected blocks' cards together (VEY-169). */
interface Resize {
  /** Where the pointer went down. */
  start: Point;
  /** Every block resized, each with its card's size then. */
  blocks: { id: string; origin: TopologySize }[];
  /** How much larger they are now, in map units. */
  by: Point;
  /** The group whose corner is dragged, with its box then (VEY-224); no block is resized then. */
  group?: { id: string; origin: Box };
}

/**
 * The sizes of the resized blocks now: each card's size before, grown by the drag, within its limits.
 *
 * @param resize - The resize.
 * @returns The sizes by node ID.
 */
function resizedTo(resize: Resize): Map<string, TopologySize> {
  return new Map(
    resize.blocks.map((one) => [
      one.id,
      keptSize({ width: one.origin.width + resize.by.x, height: one.origin.height + resize.by.y }),
    ]),
  );
}

/** A box being dragged over empty space in edit mode, which selects the blocks it touches. */
interface BoxDrag {
  /** Where the pointer went down. */
  from: Point;
  /** Where it is now. */
  to: Point;
  /** Whether Shift was held, which adds to the selection. */
  add: boolean;
}

/** Props for {@link TopologyMap}. */
export interface TopologyMapProps {
  /** Tells the screen when edit mode starts and ends, for the "Editing" chip in its header. */
  onEditingChange?: (editing: boolean) => void;
}

/**
 * The topology map (ADR 0043, VEY-125): every block of the time range and environment, who calls whom, what runs on
 * which host, and which agent reads which database, laid out from the server's columns: entry, services, and data and
 * outside. Failing calls are red and degraded ones amber; declared dependencies are dashed blue. Selecting a block
 * opens it in the side panel and, with the blast radius on, reads the map again around it: the callers that would
 * break if it fails are tinted amber, and what it calls is marked as a possible cause. Find highlights blocks and hides
 * none.
 *
 * Admins can edit the map (part 2; only Admins since ADR 0047): group blocks into systems, set criticality, pin blocks by dragging,
 * hide blocks, and declare dependencies telemetry cannot see. Edit mode works on a copy of the catalog with Undo and
 * Redo; Save applies the copy for everyone, and on a phone the map stays read only.
 *
 * @param props - What tells the screen about edit mode.
 * @returns The map with its controls, its legend, the hidden blocks, and the side panel.
 */
export function TopologyMap({ onEditingChange }: TopologyMapProps) {
  // The open alerts number the blocks, and the first one's way is drawn in red, as in the city (ADR 0052).
  const { status } = useShell();
  const alerts = useMemo(() => (status.snapshot?.alerts ?? []).filter((one) => one.n !== null), [status.snapshot]);
  const numbers = useMemo(() => badgesOf(alerts), [alerts]);
  const first = [...alerts].sort((one, other) => (one.n ?? 0) - (other.n ?? 0))[0];
  const { data, error, reload } = useTopology({ path: first && first.kind !== "host" ? nodeOfAlert(first) : null });
  const edit = useTopologyEdit(reload);
  const narrow = useNarrowScreen();
  // Only Admins change the topology (ADR 0047), whatever the server says the role may do.
  const admin = useIsAdmin();
  // One choice for the map and the city, kept for the person (ADR 0052).
  const [groupBy, setGroupBy] = useGroupBy();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  // The line selected in view mode (VEY-214), which opens its details in the side panel instead of a block's.
  const [flow, setFlow] = useState<string | null>(null);
  const [highlight, setHighlight] = useState(true);
  const zoom = useZoom();
  const [tool, setTool] = useState<EditTool>("select");
  const [selection, setSelection] = useState<EditSelection>(null);
  const [dialog, setDialog] = useState<EditDialog>(null);
  const [pendingFrom, setPendingFrom] = useState<string | null>(null);
  const [pointer, setPointer] = useState<Point | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [box, setBox] = useState<BoxDrag | null>(null);
  const [resize, setResize] = useState<Resize | null>(null);
  const [preview, setPreview] = useState<TopologyDeclaredEdge | null>(null);
  // The blocks the note above the map marks (ADR 0074), and a change of layout or place being saved.
  const [marked, setMarked] = useState<string[]>([]);
  const [placing, setPlacing] = useState(false);
  const [placeError, setPlaceError] = useState<string | null>(null);
  // Counts the double clicks on a heading, so the side panel's name field takes the focus each time (VEY-224).
  const [renaming, setRenaming] = useState(0);
  const draft = edit.draft;
  const editing = draft !== null;
  const interactive = editing && !narrow;
  const focused = useTopology({ focus: selected, enabled: highlight && selected !== null && !editing });
  // The dependency the open dialog would add is drawn before it is added, with the new block it names, if any.
  const adding =
    preview && draft && dialog?.kind === "dependency" && !dialog.replacing && preview.from !== preview.to
      ? draft.edges.some((one) => sameEdge(one, preview))
        ? null
        : preview
      : null;
  const fresh = useMemo(() => {
    if (!adding || !data || !draft) {
      return null;
    }

    const before = applyCatalog(data, draft);

    return {
      edge: declaredEdge(adding).id,
      node: before.nodes.some((node) => node.id === adding.to) ? null : adding.to,
      kind: adding.kind,
    };
  }, [adding, data, draft]);
  const shown = useMemo(() => {
    if (!data || !draft) {
      return data;
    }

    // Editing a fixed map shows the blocks left off it too, so an Admin can place them (ADR 0074).
    const drawn = {
      ...applyCatalog(data, adding ? addDependency(draft, adding, fresh?.node != null) : draft),
      layout: data.layout === "fixed" ? ("fixed-new" as const) : data.layout,
    };
    // While a drag goes on, the map draws the arrangement as it would be let go (VEY-224).
    const moving = dragChange(drag, resize);
    const placed = moving ? rearrange(draft, arrange(drawn, groupBy, { hostsAsFrames: true }), moving) : null;
    const sizes = resize && !resize.group ? resizedTo(resize) : new Map<string, TopologySize>();

    if (!placed && sizes.size === 0) {
      return drawn;
    }

    return {
      ...drawn,
      groupPlaces: placed?.groupPlaces ?? drawn.groupPlaces,
      blockPlaces: placed?.blockPlaces ?? drawn.blockPlaces,
      nodes: drawn.nodes.map((node) => ({ ...node, size: sizes.get(node.id) ?? node.size })),
    };
  }, [data, draft, drag, resize, adding, fresh, groupBy]);
  const layout = useMemo(() => (shown ? layoutMap(shown, groupBy) : null), [shown, groupBy]);
  const svg = useRef<SVGSVGElement>(null);
  const find = useRef<HTMLInputElement>(null);
  const justDragged = useRef(false);
  const markers = markerIds(useId());
  const { change, undo, redo } = edit;

  useEffect(() => {
    onEditingChange?.(editing);
  }, [editing, onEditingChange]);

  // While the map is edited its zoom holds still: the frame fills the window (VEY-226), so a group that grows under a
  // drag would otherwise refit the drawing and move every card. Leaving edit mode fits it again, if it was fitted.
  const heldFit = useRef(false);
  const { fitted: zoomFitted, zoom: zoomNow, zoomTo, fit: refit } = zoom;

  useEffect(() => {
    if (editing && zoomFitted && !heldFit.current) {
      heldFit.current = true;
      zoomTo(zoomNow);
    } else if (!editing && heldFit.current) {
      heldFit.current = false;
      refit();
    }
  }, [editing, zoomFitted, zoomNow, zoomTo, refit]);

  // "/" finds a block, as the approved map's search box shows, unless the person is typing somewhere.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping(event.target)) {
        event.preventDefault();
        find.current?.focus();
      }
    };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, []);

  /** Leaves edit mode's own state behind, as Save and Cancel do. */
  const resetEdit = useCallback(() => {
    setTool("select");
    setSelection(null);
    setDialog(null);
    setPendingFrom(null);
    setPointer(null);
    setDrag(null);
    setBox(null);
    setResize(null);
  }, []);

  /** A pointer's place on the map, in map units, whatever the zoom. */
  const toMap = useCallback(
    (event: { clientX: number; clientY: number }): Point => {
      const rect = svg.current?.getBoundingClientRect();
      const width = layout?.width ?? 1;
      const scale = rect && rect.width > 0 ? width / rect.width : 1;

      return { x: (event.clientX - (rect?.left ?? 0)) * scale, y: (event.clientY - (rect?.top ?? 0)) * scale };
    },
    [layout],
  );

  // Dragging a block pins it where it is let go; dragging over empty space selects the blocks the box touches.
  useEffect(() => {
    if (!drag && !box && !resize) {
      return undefined;
    }

    const move = (event: PointerEvent) => {
      const at = toMap(event);

      if (drag) {
        const dx = at.x - drag.start.x;
        const dy = at.y - drag.start.y;
        const moved = drag.moved || Math.hypot(dx, dy) > dragThreshold;
        setDrag({
          ...drag,
          moved,
          by: keptMove(drag.group ? [drag.group.origin] : drag.blocks.map((one) => one.origin), { x: dx, y: dy }),
        });
      }

      if (box) {
        setBox({ ...box, to: at });
      }

      if (resize) {
        setResize({ ...resize, by: { x: at.x - resize.start.x, y: at.y - resize.start.y } });
      }
    };
    const up = () => {
      if (drag) {
        if (drag.moved && draft) {
          // The click that ends a drag is not a selection; a drag let go elsewhere has no click to swallow.
          justDragged.current = true;
          window.setTimeout(() => {
            justDragged.current = false;
          }, 0);
          const moved = dragChange(drag, null);

          if (moved && layout) {
            change(rearrange(draft, layout.arrangement, moved));
          }

          setSelection(drag.then ?? { kind: "nodes", ids: drag.blocks.map((one) => one.id) });
        }

        setDrag(null);
      }

      if (resize) {
        if (draft && layout && resize.group && (resize.by.x !== 0 || resize.by.y !== 0)) {
          change(rearrange(draft, layout.arrangement, dragChange(null, resize) ?? {}));
        } else if (draft && (resize.by.x !== 0 || resize.by.y !== 0)) {
          change(sizeAll(draft, resizedTo(resize)));
        }

        setResize(null);
      }

      if (box) {
        // A drag selects the blocks the box touches; a click on empty space ends a connection, or clears.
        const rect = boxOf(box);
        setBox(null);

        if (rect.width > dragThreshold || rect.height > dragThreshold) {
          const inside = (layout?.nodes ?? []).filter((one) => touches(one, rect)).map((one) => one.node.id);
          const before = box.add && selection?.kind === "nodes" ? selection.ids : [];
          const ids = [...new Set([...before, ...inside])];
          setSelection(ids.length > 0 ? { kind: "nodes", ids } : null);
        } else if (tool === "connect" && pendingFrom) {
          setDialog({ kind: "dependency", from: pendingFrom, to: null, replacing: null });
          setPendingFrom(null);
          setPointer(null);
        } else if (!box.add) {
          setSelection(null);
        }
      }
    };
    const cancel = () => {
      setDrag(null);
      setBox(null);
      setResize(null);
    };

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);

    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
  }, [drag, box, resize, draft, change, toMap, layout, selection, tool, pendingFrom]);

  // Edit mode's keys: Escape cancels a connection or a dialog, Ctrl+Z and Ctrl+Y undo and redo, Delete deletes the
  // selected declared edge, and the arrow keys move the focused, selected block.
  useEffect(() => {
    if (!interactive || !draft || !layout) {
      return undefined;
    }

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (dialog) {
          event.preventDefault();
          setDialog(null);
        } else if (pendingFrom) {
          event.preventDefault();
          setPendingFrom(null);
          setPointer(null);
        } else if (drag) {
          setDrag(null);
        }

        return;
      }

      if (isTyping(event.target)) {
        return;
      }

      const key = event.key.toLowerCase();

      if ((event.ctrlKey || event.metaKey) && key === "z") {
        event.preventDefault();

        if (event.shiftKey) {
          redo();
        } else {
          undo();
        }

        return;
      }

      if ((event.ctrlKey || event.metaKey) && key === "y") {
        event.preventDefault();
        redo();

        return;
      }

      if ((event.key === "Delete" || event.key === "Backspace") && selection?.kind === "edge") {
        const edge = shown?.edges.find((one) => one.id === selection.id);
        const declared = edge && draft.edges.find((one) => sameEdge(one, edge));

        if (declared) {
          event.preventDefault();
          change(removeEdge(draft, declared));
          setSelection(null);
        }

        return;
      }

      const arrows: Record<string, Point> = {
        ArrowLeft: { x: -1, y: 0 },
        ArrowRight: { x: 1, y: 0 },
        ArrowUp: { x: 0, y: -1 },
        ArrowDown: { x: 0, y: 1 },
      };
      const step = arrows[event.key];
      const id = (event.target as Element | null)?.closest?.("[data-node]")?.getAttribute("data-node");
      const heading = (event.target as Element | null)?.closest?.("[data-group]")?.getAttribute("data-group");
      const box = heading ? layout.arrangement.groups.find((one) => one.id === heading) : undefined;

      // A group's focused heading moves the group, and with Alt resizes it (VEY-224).
      if (step && box) {
        event.preventDefault();
        const size = event.shiftKey ? 1 : arrowStep;
        const next = event.altKey
          ? { ...box, width: box.width + step.x * size, height: box.height + step.y * size }
          : { ...box, x: Math.max(0, box.x + step.x * size), y: Math.max(0, box.y + step.y * size) };
        change(rearrange(draft, layout.arrangement, { groups: new Map([[box.id, next]]) }));

        return;
      }

      // The focused block moves with the rest of the selection, as a drag moves them, and with Alt they grow and
      // shrink instead (VEY-169).
      if (step && id && selection?.kind === "nodes" && selection.ids.includes(id)) {
        const placed = layout.nodes.filter((one) => selection.ids.includes(one.node.id));

        if (placed.length > 0 && event.altKey) {
          event.preventDefault();
          const size = event.shiftKey ? 1 : arrowStep;
          change(
            sizeAll(
              draft,
              new Map(
                placed.map((one) => [
                  one.node.id,
                  { width: one.width + step.x * size, height: one.height + step.y * size },
                ]),
              ),
            ),
          );
        } else if (placed.length > 0) {
          event.preventDefault();
          const size = event.shiftKey ? 1 : arrowStep;
          const by = keptMove(placed, { x: step.x * size, y: step.y * size });
          change(
            rearrange(draft, layout.arrangement, {
              blocks: new Map(placed.map((one) => [one.node.id, { x: one.x + by.x, y: one.y + by.y }])),
            }),
          );
        }
      }
    };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [interactive, draft, layout, shown, dialog, pendingFrom, drag, selection, change, undo, redo]);

  if (!data || !shown || !layout) {
    return (
      <section className="topo" aria-label="Topology map">
        {error ? (
          <p className="topo-message" role="alert">
            The map could not be read: {error}
          </p>
        ) : (
          <p className="topo-message">Reading the map…</p>
        )}
      </section>
    );
  }

  const selectedNodes = selection?.kind === "nodes" ? selection.ids : [];
  const node = shown.nodes.find((one) => one.id === selected) ?? null;
  const group = node || selected === null ? null : groupOf(shown, selected);
  const focus = !editing && highlight && focused.data?.focus?.node === selected ? focused.data.focus : null;
  const words = query.trim().toLowerCase();
  const found = new Set(
    words ? shown.nodes.filter((one) => one.name.toLowerCase().includes(words)).map((one) => one.id) : marked,
  );
  // A change made outside edit mode (ADR 0074): the catalog read as saved, changed, and saved for everyone at once.
  const saveNow = (changeCatalog: (catalog: TopologyCatalog) => TopologyCatalog) => {
    setPlacing(true);
    setPlaceError(null);
    void api
      .topologyCatalog()
      .then((catalog) => api.saveTopologyCatalog(changeCatalog(catalog)))
      .then(
        () => reload(),
        (failure: unknown) =>
          setPlaceError(failure instanceof ApiError || failure instanceof Error ? failure.message : String(failure)),
      )
      .finally(() => setPlacing(false));
  };
  const chooseLayout = (next: TopologyLayout) => {
    setMarked([]);
    saveNow((catalog) => withLayout(catalog, data, next));
  };
  const keepBlocks = (ids: string[]) => saveNow((catalog) => placeBlocks(catalog, data, ids));
  const hideBlock = (id: string) => {
    setSelected(null);
    saveNow((catalog) => setNodes(catalog, [id], { hidden: true }));
  };
  const mapLayout: TopologyLayout = data.layout ?? "open";
  const freshIds = [...layout.arrangement.fresh];
  const quietIds = layout.nodes.filter((one) => one.node.quiet).map((one) => one.node.id);
  const connectFrom = (id: string) => {
    setTool("connect");
    setDialog(null);
    setPendingFrom(id);
    setPointer(null);
  };
  const onNode = (id: string, add: boolean) => {
    if (!interactive) {
      setSelected(id);
      setFlow(null);

      return;
    }

    if (justDragged.current) {
      justDragged.current = false;

      return;
    }

    if (tool === "connect") {
      if (!pendingFrom) {
        setPendingFrom(id);
        setPointer(null);
      } else if (pendingFrom === id) {
        setPendingFrom(null);
      } else {
        setDialog({ kind: "dependency", from: pendingFrom, to: id, replacing: null });
        setPendingFrom(null);
        setPointer(null);
      }

      return;
    }

    if (add) {
      const ids = selectedNodes.includes(id) ? selectedNodes.filter((one) => one !== id) : [...selectedNodes, id];
      setSelection(ids.length > 0 ? { kind: "nodes", ids } : null);
    } else {
      setSelection({ kind: "nodes", ids: [id] });
    }

    setDialog(null);
  };
  const onDragStart = (id: string, event: ReactPointerEvent<SVGGElement>) => {
    const placed = layout.nodes.find((one) => one.node.id === id);

    if (!interactive || tool !== "select" || event.button !== 0 || !placed) {
      return;
    }

    // Pressing one of several selected blocks carries the others along; any other block moves alone.
    const others =
      selection?.kind === "nodes" && selection.ids.includes(id)
        ? layout.nodes.filter((one) => one.node.id !== id && selection.ids.includes(one.node.id))
        : [];
    const blocks = [placed, ...others].map((one) => ({ id: one.node.id, origin: { x: one.x, y: one.y } }));
    setDrag({ id, start: toMap(event), blocks, by: { x: 0, y: 0 }, moved: false });
  };
  // A frame's group (VEY-211): selected in view mode; in edit mode a system or a host to edit, or an environment's
  // blocks. Its blocks are those of every frame of the group, as a host's blocks may stand in several columns.
  const editGroup = (frame: PlacedFrame): EditSelection =>
    frame.systemId
      ? { kind: "system", id: frame.systemId }
      : frame.kind === "host"
        ? { kind: "host", name: frame.label }
        : { kind: "group", id: frame.group };
  const onFrame = (frame: PlacedFrame) => {
    const id = groupIdOf(frame);

    if (!interactive) {
      if (id !== null) {
        setSelected(id);
        setFlow(null);
      }

      return;
    }

    if (justDragged.current) {
      justDragged.current = false;

      return;
    }

    setSelection(editGroup(frame));
    setDialog(null);
  };
  const frameBox = (frame: PlacedFrame): Box => ({ x: frame.x, y: frame.y, width: frame.width, height: frame.height });
  const onFrameDown = (frame: PlacedFrame, event: ReactPointerEvent<SVGGElement>) => {
    if (!interactive || tool !== "select" || event.button !== 0) {
      return;
    }

    // Dragging the heading moves the whole group with its blocks, and leaves the group selected (VEY-224).
    setDrag({
      id: frame.group,
      start: toMap(event),
      blocks: [],
      by: { x: 0, y: 0 },
      moved: false,
      then: editGroup(frame),
      group: { id: frame.group, origin: frameBox(frame) },
    });
  };
  const onGroupResizeStart = (frame: PlacedFrame, event: ReactPointerEvent<SVGRectElement>) => {
    if (!interactive || tool !== "select" || event.button !== 0) {
      return;
    }

    event.stopPropagation();
    setSelection(editGroup(frame));
    setResize({
      start: toMap(event),
      blocks: [],
      by: { x: 0, y: 0 },
      group: { id: frame.group, origin: frameBox(frame) },
    });
  };
  const onResizeStart = (id: string, event: ReactPointerEvent<SVGRectElement>) => {
    if (!interactive || tool !== "select" || event.button !== 0) {
      return;
    }

    // The corner of one selected block resizes every selected block by as much.
    const ids = selection?.kind === "nodes" && selection.ids.includes(id) ? selection.ids : [id];
    const blocks = layout.nodes
      .filter((one) => ids.includes(one.node.id))
      .map((one) => ({ id: one.node.id, origin: { width: one.width, height: one.height } }));
    setResize({ start: toMap(event), blocks, by: { x: 0, y: 0 } });
  };
  const onCanvasDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    const target = event.target as Element;

    if (
      !interactive ||
      event.button !== 0 ||
      target.closest("[data-node], .topo-edge-pick, .topo-frame-head, .topo-frame-resize")
    ) {
      return;
    }

    const at = toMap(event);
    setBox({ from: at, to: at, add: event.shiftKey });
  };
  const hide = (ids: string[]) => {
    if (draft) {
      change(setNodes(draft, ids, { hidden: true }));
      setSelection(null);
    }
  };
  // Blocks placed by hand can be put back in their columns (VEY-224).
  const anyPlaced = selectedNodes.some((id) => layout.arrangement.blocks.get(id)?.placed);
  const pending = pendingFrom ? (layout.nodes.find((one) => one.node.id === pendingFrom) ?? null) : null;
  const pendingName = pending?.node.name ?? null;

  return (
    <section className={editing ? "topo editing" : "topo"} aria-label="Topology map">
      <div className="topo-tools">
        <p className="topo-count">
          {layout.nodes.filter((one) => !one.node.quiet).length - (fresh?.node ? 1 : 0)} blocks ·{" "}
          {shown.edges.filter((edge) => edge.kind === "calls" && edge.source !== "declared").length} calls
          <HelpTip label="the topology map">
            Every block seen in the time range and who depends on whom: calls from traces, what runs on which host from
            metrics, which agent reads which database, and dependencies declared by hand, dashed. Red paths are failing
            (5% errors or more), amber ones degraded (1% or more). Select a block to see what would break if it fails.
          </HelpTip>
        </p>
        {!editing && (
          <TopologyLayoutMenu
            layout={mapLayout}
            mayChange={data.mayEdit && admin}
            saving={placing}
            onChoose={chooseLayout}
          />
        )}
        {data.mayEdit &&
          admin &&
          !editing &&
          (narrow ? (
            <span className="topo-edit-narrow small">
              <TopologyIcon name="edit" />
              Editing needs a wider screen
            </span>
          ) : (
            <button type="button" className="button topo-edit-start" disabled={edit.starting} onClick={edit.start}>
              <TopologyIcon name="edit" />
              {edit.starting ? "Opening…" : "Edit topology"}
            </button>
          ))}
        <div className="topo-group" role="group" aria-label="Group by">
          <span>Group by</span>
          <div className="topo-seg">
            {groupings.map((one) => (
              <button
                key={one.value}
                type="button"
                aria-pressed={groupBy === one.value}
                onClick={() => setGroupBy(one.value)}
              >
                {one.label}
              </button>
            ))}
          </div>
        </div>
        <label className="topo-find">
          <TopologyIcon name="search" />
          <span className="visually-hidden">Find a block</span>
          <input
            ref={find}
            type="search"
            placeholder="Find a block…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {words ? (
            <span className="topo-found" aria-live="polite">
              {found.size} found
            </span>
          ) : (
            <kbd aria-hidden="true">/</kbd>
          )}
        </label>
      </div>

      {!editing && (edit.error ?? placeError) && (
        <p className="topo-message" role="alert">
          {edit.error ?? placeError}
        </p>
      )}

      <div className="topo-body">
        <div className="topo-canvas">
          {!editing && (
            <TopologyChanges
              layout={mapLayout}
              fresh={freshIds}
              quiet={quietIds}
              leftOut={layout.arrangement.leftOut}
              mayAdd={data.mayEdit && admin}
              saving={placing}
              shown={marked}
              onShow={setMarked}
              onAdd={(id) => keepBlocks([id])}
            />
          )}
          {editing && (
            <TopologyEditBar
              tool={tool}
              onTool={(next) => {
                setTool(next);
                setPendingFrom(null);
                setPointer(null);
              }}
              selectedBlocks={selectedNodes.length}
              anyPlaced={anyPlaced}
              onGroup={() => setDialog({ kind: "group", ids: selectedNodes })}
              onPutBack={() => {
                if (draft) {
                  change(
                    rearrange(draft, layout.arrangement, {
                      blocks: new Map(selectedNodes.map((id) => [id, null])),
                    }),
                  );
                }
              }}
              onHide={() => hide(selectedNodes)}
              onArrange={(style) => {
                if (draft) {
                  // A star centres on the one selected block, else on the block with the most lines.
                  const centre = selectedNodes.length === 1 ? (selectedNodes[0] ?? null) : null;
                  change(arrangeCatalog(draft, shown, groupBy, style, centre));
                  setSelection(null);
                }
              }}
              canUndo={edit.canUndo}
              canRedo={edit.canRedo}
              onUndo={undo}
              onRedo={redo}
              changes={edit.changes}
              saving={edit.saving}
              error={edit.error}
              onCancel={() => {
                edit.stop();
                resetEdit();
              }}
              onSave={() => {
                void edit.save().then((saved) => {
                  if (saved) {
                    resetEdit();
                  }
                });
              }}
              narrow={narrow}
            />
          )}
          {interactive && tool === "connect" && !dialog && (
            <p className="topo-connect-hint" role="status">
              {pendingName ? (
                <>
                  From <b>{pendingName}</b>: pick the block it depends on, or{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setDialog({ kind: "dependency", from: pendingFrom as string, to: null, replacing: null });
                      setPendingFrom(null);
                      setPointer(null);
                    }}
                  >
                    name one outside the map
                  </button>
                  . Escape cancels.
                </>
              ) : (
                "Pick the block that depends on another."
              )}
            </p>
          )}
          {shown.nodes.length === 0 ? (
            <p className="topo-message">
              No blocks in this range. Services show once they send traces, hosts once they send metrics.
            </p>
          ) : (
            <div
              className="topo-stage"
              onKeyDown={(event) => {
                if (event.key === "Escape" && (selected || flow) && !interactive) {
                  setSelected(null);
                  setFlow(null);
                }
              }}
            >
              {/* Fitted when it opens, zoomed and moved by the person (VEY-138); in edit mode a drag moves blocks. */}
              <ZoomCanvas
                label="Dependency map"
                size={{ width: layout.width, height: layout.height }}
                pan={!interactive}
                zoom={zoom}
                fill
              >
                {(zoom) => (
                  <MapDrawing
                    svgRef={svg}
                    map={shown}
                    layout={layout}
                    zoom={zoom}
                    markers={markers}
                    selected={interactive ? null : selected}
                    found={found}
                    blast={new Set(focus?.blastRadius ?? [])}
                    causes={new Set(focus?.suspects ?? [])}
                    onSelect={onNode}
                    flow={interactive ? null : flow}
                    onFlow={
                      interactive
                        ? undefined
                        : (id) => {
                            setSelected(null);
                            setFlow((current) => (current === id ? null : id));
                          }
                    }
                    onFrame={onFrame}
                    members={new Set(group ? (focus?.members ?? group.nodeIds) : [])}
                    fresh={fresh}
                    numbers={numbers}
                    path={editing ? [] : (data?.path ?? [])}
                    edit={
                      interactive
                        ? {
                            tool,
                            nodes: new Set(selectedNodes),
                            edge: selection?.kind === "edge" ? selection.id : null,
                            group:
                              selection?.kind === "system" || selection?.kind === "group"
                                ? selection.id
                                : selection?.kind === "host"
                                  ? `host:${selection.name}`
                                  : null,
                            dragging: new Set(drag?.moved ? drag.blocks.map((one) => one.id) : []),
                            onGroupResizeStart,
                            onRename: (frame) => {
                              setSelection(editGroup(frame));
                              setDialog(null);
                              setRenaming((now) => now + 1);
                            },
                            pending,
                            pointer,
                            box: box ? boxOf(box) : null,
                            onEdge: (id) => {
                              if (tool === "select") {
                                setSelection({ kind: "edge", id });
                                setDialog(null);
                              }
                            },
                            onFrameDown,
                            onDragStart,
                            onResizeStart,
                            onCanvasDown,
                            onPointerMove: (event) => {
                              if (pendingFrom) {
                                setPointer(toMap(event));
                              }
                            },
                          }
                        : null
                    }
                  />
                )}
              </ZoomCanvas>
            </div>
          )}

          <div className="topo-foot">
            {(node ?? group) && focus ? (
              <p className="topo-banner" role="status">
                <TopologyIcon name="incident" />
                <span>
                  Blast radius of {(node ?? group)?.name}: {focus.blastRadius.length}{" "}
                  {focus.blastRadius.length === 1 ? "caller" : "callers"} · {focus.suspects.length} possible{" "}
                  {focus.suspects.length === 1 ? "cause" : "causes"}
                </span>
                <button type="button" onClick={() => setSelected(null)}>
                  Clear
                </button>
              </p>
            ) : (
              <span />
            )}
            {/* Under the map, where they cover none of it (VEY-138). */}
            <ZoomTools zoom={zoom} />
          </div>

          <Legend map={shown} groupBy={groupBy} editing={editing} fresh={layout.arrangement.fresh.size > 0} />
          <HiddenTray
            hidden={shown.hidden}
            onShow={
              interactive && draft
                ? (id) => {
                    change(setNode(draft, id, { hidden: false }));
                  }
                : null
            }
          />
        </div>

        {interactive && draft ? (
          <TopologyEditSide
            // The dialog names blocks that exist, not the new one it draws itself.
            map={fresh?.node ? { ...shown, nodes: shown.nodes.filter((one) => one.id !== fresh.node) } : shown}
            draft={draft}
            selection={selection}
            dialog={dialog}
            onChange={change}
            onSelect={setSelection}
            onDialog={setDialog}
            onConnectFrom={connectFrom}
            arrangement={layout.arrangement}
            renaming={renaming}
            onPreview={setPreview}
          />
        ) : flow && shown.edges.some((one) => one.id === flow) ? (
          <aside className="topo-side topo-side-flow" aria-label="Selected flow">
            <FlowDetails edge={flow} onClose={() => setFlow(null)} />
          </aside>
        ) : group ? (
          <TopologyGroupSide
            map={shown}
            group={group}
            focus={focus}
            highlight={highlight}
            onHighlight={setHighlight}
            onSelect={setSelected}
          />
        ) : (
          <TopologySide
            map={shown}
            node={node}
            focus={focus}
            highlight={highlight}
            onHighlight={setHighlight}
            onSelect={setSelected}
            newBlock={
              node && data.mayEdit && admin && mapLayout !== "fixed" && layout.arrangement.fresh.has(node.id)
                ? {
                    onKeep: () => keepBlocks([node.id]),
                    onMove: () => edit.start(),
                    onHide: () => hideBlock(node.id),
                    saving: placing,
                  }
                : null
            }
          />
        )}
      </div>
    </section>
  );
}

/** Whether a key went to a field the person is typing in. */
function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;

  return Boolean(
    element && (element.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName ?? "")),
  );
}

/** The rectangle a box drag spans, whichever way it was dragged. */
function boxOf(drag: BoxDrag): Box {
  return {
    x: Math.min(drag.from.x, drag.to.x),
    y: Math.min(drag.from.y, drag.to.y),
    width: Math.abs(drag.to.x - drag.from.x),
    height: Math.abs(drag.to.y - drag.from.y),
  };
}

/** Whether two rectangles overlap. */
function touches(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** What the drawing needs in edit mode. */
export interface MapEdit {
  /** The tool in use. */
  tool: EditTool;
  /** The selected blocks. */
  nodes: Set<string>;
  /** The selected edge's ID, or null. */
  edge: string | null;
  /** The selected group's ID, a system's or `host:<name>`, or null. */
  group: string | null;
  /** The blocks being dragged. */
  dragging: Set<string>;
  /** The block a connection starts from, or null. */
  pending: PlacedNode | null;
  /** The pointer while connecting, or null. */
  pointer: Point | null;
  /** The selection box being dragged, or null. */
  box: Box | null;
  /** Selects an edge. */
  onEdge: (id: string) => void;
  /** The pointer went down on a frame's heading, which starts moving its whole group (VEY-211). */
  onFrameDown: (frame: PlacedFrame, event: ReactPointerEvent<SVGGElement>) => void;
  /** The pointer went down on a frame's corner, which starts resizing the group (VEY-224). */
  onGroupResizeStart: (frame: PlacedFrame, event: ReactPointerEvent<SVGRectElement>) => void;
  /** Renames a frame's group, from a double click on its heading (VEY-224). */
  onRename: (frame: PlacedFrame) => void;
  /** Starts resizing the selected blocks from one's corner. */
  onResizeStart: (id: string, event: ReactPointerEvent<SVGRectElement>) => void;
  /** Starts dragging a block. */
  onDragStart: (id: string, event: ReactPointerEvent<SVGGElement>) => void;
  /** A press on empty space, which starts a selection box. */
  onCanvasDown: (event: ReactPointerEvent<SVGSVGElement>) => void;
  /** The pointer moving over the map, for the line drawn while connecting. */
  onPointerMove: (event: ReactPointerEvent<SVGSVGElement>) => void;
}

/** Props for {@link MapDrawing}. */
export interface MapDrawingProps {
  /** The SVG element, for turning the pointer's place into map units. */
  svgRef: RefObject<SVGSVGElement | null>;
  /** The map. */
  map: Topology;
  /** Where everything goes. */
  layout: MapLayout;
  /** How large it is drawn. */
  zoom: number;
  /** Its arrowheads. */
  markers: ReturnType<typeof markerIds>;
  /** The selected block's or group's ID, or null. */
  selected: string | null;
  /** The blocks of the selected group, drawn as selected with it (VEY-211). */
  members?: Set<string>;
  /** Selects a frame's group from its heading; without it the headings are only words. */
  onFrame?: (frame: PlacedFrame) => void;
  /** The blocks Find found. */
  found: Set<string>;
  /** The callers that would break if the selected block fails. */
  blast: Set<string>;
  /** What the selected block calls, which may be the cause. */
  causes: Set<string>;
  /** Selects a block; `add` is true with Shift. */
  onSelect: (id: string, add: boolean) => void;
  /** The line selected in view mode, or null. */
  flow?: string | null;
  /** Selects a line in view mode (VEY-214); missing in edit mode and on a preview. */
  onFlow?: (id: string) => void;
  /** Edit mode's selection and handlers, or null outside edit mode. */
  edit: MapEdit | null;
  /** The dependency the open dialog would add, and the new block it names, drawn as being connected; or null. */
  fresh?: { edge: string; node: string | null; kind: TopologyDeclaredEdge["kind"] } | null;
  /** Each block's alert number, as Needs you counts them (ADR 0052). */
  numbers?: Map<string, Badge>;
  /** The way of the first alert, as node IDs from an entry block, drawn in red; empty for none. */
  path?: string[];
}

/** The map itself: its column headings, frames, edges with their labels, and cards, and in edit mode what is drawn. */
export function MapDrawing({
  svgRef,
  map,
  layout,
  zoom,
  markers,
  selected,
  members = new Set(),
  onFrame,
  found,
  blast,
  causes,
  onSelect,
  flow = null,
  onFlow,
  edit,
  fresh = null,
  numbers = new Map(),
  path = [],
}: MapDrawingProps) {
  // The way's steps, one dependency from each block of it to the next.
  const steps = new Set(path.slice(1).map((to, at) => `${path[at] ?? ""}>${to}`));
  const names = new Map(map.nodes.map((node) => [node.id, node.name]));
  const to = map.to;
  // New on the map (ADR 0074): marked only outside edit mode, where the arrangement is the one saved.
  const isNew = (id: string) => !edit && layout.arrangement.fresh.has(id);
  const related = (id: string) =>
    map.edges.filter(
      (edge) => (edge.kind === "runs-on" && edge.to === id) || (edge.kind === "reads" && edge.from === id),
    ).length;
  const finding = found.size > 0;
  const sentence = (edge: (typeof layout.edges)[number]["edge"]) =>
    edgeSentence(edge, names.get(edge.from) ?? edge.from, names.get(edge.to) ?? edge.to);
  const badgeOf = (id: string): CardBadge | null =>
    blast.has(id)
      ? { text: "↑ would break", tone: "blast" }
      : causes.has(id)
        ? { text: "possible cause", tone: "cause" }
        : null;
  const pending = edit?.pending ?? null;
  const pointer = edit?.pointer ?? null;
  const classes = ["topo-svg", edit ? `editing ${edit.tool}` : ""].filter(Boolean).join(" ");

  return (
    <svg
      ref={svgRef}
      className={classes}
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      width={layout.width * zoom}
      height={layout.height * zoom}
      role="group"
      aria-label={`Map of ${map.nodes.length} blocks`}
      onPointerDown={edit?.onCanvasDown}
      onPointerMove={edit?.onPointerMove}
    >
      <Markers ids={markers} />
      {layout.heads.map((head) => (
        <text key={head.key} className="topo-head" x={head.x} y={head.y}>
          {`${head.text.toUpperCase()} · ${head.count}`}
        </text>
      ))}
      {layout.frames.map((frame) => (
        <FrameBox
          key={frame.key}
          frame={frame}
          health={frameHealth(frame, map)}
          onSelect={onFrame}
          onHeadDown={edit?.onFrameDown}
          onResizeDown={edit?.onGroupResizeStart}
          onRename={edit?.onRename}
          selected={edit ? edit.group === frame.group : groupIdOf(frame) !== null && groupIdOf(frame) === selected}
        />
      ))}
      {layout.edges.map((placed) => (
        <EdgeLine
          onPath={steps.has(`${placed.edge.from}>${placed.edge.to}`)}
          key={placed.edge.id}
          placed={placed}
          markers={markers}
          title={sentence(placed.edge)}
          dim={finding && !found.has(placed.edge.from) && !found.has(placed.edge.to)}
          selected={edit ? edit.edge === placed.edge.id : flow === placed.edge.id}
          onSelect={
            edit
              ? edit.tool === "select"
                ? edit.onEdge
                : undefined
              : placed.edge.kind === "runs-on"
                ? undefined
                : onFlow
          }
          keyboard={edit ? undefined : false}
          fresh={fresh?.edge === placed.edge.id}
        />
      ))}
      {layout.edges.map((placed) => {
        const isFresh = fresh?.edge === placed.edge.id;
        const text = isFresh ? `${kindWord(fresh.kind)} · new` : edgeLabel(placed.edge);

        return (
          text && (
            <EdgePill
              key={`pill-${placed.edge.id}`}
              x={placed.label.x}
              y={placed.label.y}
              text={text}
              tone={isFresh ? "pending" : edgeTone(placed.edge)}
              title={sentence(placed.edge)}
              dim={finding && !found.has(placed.edge.from) && !found.has(placed.edge.to)}
              selected={!edit && flow === placed.edge.id}
              onSelect={!edit && onFlow && placed.edge.kind !== "runs-on" ? () => onFlow(placed.edge.id) : undefined}
            />
          )
        );
      })}
      {pending && pointer && (
        <path
          className="topo-edge pending"
          d={rubberBand(pending, pointer)}
          markerEnd={`url(#${markers.pending})`}
          aria-hidden="true"
        />
      )}
      {layout.nodes.map((placed) => (
        <NodeCard
          key={placed.node.id}
          node={placed.node}
          box={placed}
          figures={nodeFigures(placed.node, related(placed.node.id), to)}
          selected={
            edit
              ? edit.nodes.has(placed.node.id) || pending?.node.id === placed.node.id
              : placed.node.id === selected || members.has(placed.node.id)
          }
          tint={blast.has(placed.node.id) ? "blast" : causes.has(placed.node.id) ? "cause" : null}
          badge={badgeOf(placed.node.id)}
          number={numbers.get(placed.node.id) ?? null}
          found={found.has(placed.node.id)}
          dim={finding && !found.has(placed.node.id)}
          onSelect={onSelect}
          onDragStart={edit?.onDragStart}
          dragging={edit?.dragging.has(placed.node.id) ?? false}
          onResizeStart={edit?.tool === "select" && edit.nodes.has(placed.node.id) ? edit.onResizeStart : undefined}
          fresh={fresh?.node === placed.node.id}
          isNew={isNew(placed.node.id)}
        />
      ))}
      {edit?.box && (
        <rect
          className="topo-select-box"
          x={edit.box.x}
          y={edit.box.y}
          width={edit.box.width}
          height={edit.box.height}
          rx={4}
        />
      )}
    </svg>
  );
}

/**
 * A frame's group health in words (ADR 0052): how many of its blocks burn and glow, and a host's own fire or glow;
 * null when all is calm. The frame's key names its group: a system, a host, or an environment.
 */
function frameHealth(frame: PlacedFrame, map: Topology): { words: string; critical: boolean } | null {
  const id = groupIdOf(frame);
  const group = id === null ? undefined : map.groups.find((one) => one.id === id);

  if (!group) {
    return null;
  }

  const words = [
    group.criticals ? `${group.criticals} on fire` : null,
    group.warnings ? `${group.warnings} glowing` : null,
    group.state === "critical" ? "host on fire" : group.state === "warning" ? "host glowing" : null,
  ].filter(Boolean);

  return words.length === 0
    ? null
    : { words: words.join(" · "), critical: (group.criticals ?? 0) > 0 || group.state === "critical" };
}

/** The dashed line from the block a connection starts at to the pointer. */
function rubberBand(from: PlacedNode, to: Point): string {
  const right = to.x >= from.x + from.width / 2;
  const x1 = right ? from.x + from.width : from.x;
  const y1 = from.y + from.height / 2;
  const middle = (x1 + to.x) / 2;

  return `M${x1} ${y1}C${middle} ${y1} ${middle} ${to.y} ${to.x} ${to.y}`;
}

/** Props for {@link Legend}. */
interface LegendProps {
  /** The map, for the marks it uses. */
  map: Topology;
  /** How it is grouped. */
  groupBy: GroupBy;
  /** Whether edit mode is on, which explains every mark of editing. */
  editing: boolean;
  /** Whether a block is drawn as new (ADR 0074). */
  fresh: boolean;
}

/** The legend under the map: health, the kinds of edges, the blast radius's marks, and what was set by hand. */
function Legend({ map, groupBy, editing, fresh }: LegendProps) {
  const quiet = map.nodes.some((node) => node.quiet);
  const declared = editing || map.edges.some((edge) => edge.source === "declared");
  const critical = editing || map.nodes.some((node) => node.criticality === "critical" || node.criticality === "low");

  return (
    <ul className="topo-legend" aria-label="Legend">
      <li>
        <span className="topo-key-dots" aria-hidden="true">
          <i className="ok" />
          <i className="warning" />
          <i className="critical" />
        </span>
        health
      </li>
      <li>
        <span className="topo-key-line" aria-hidden="true" />
        {editing ? "from telemetry · hide only" : "call (traces)"}
      </li>
      <li>
        <span className="topo-key-line degraded" aria-hidden="true" />
        degraded
      </li>
      <li>
        <span className="topo-key-line failing" aria-hidden="true" />
        failing
      </li>
      <li>
        <span className="topo-key-line reads" aria-hidden="true" />
        agent reads · check watches
      </li>
      {declared && (
        <li>
          <span className="topo-key-line declared" aria-hidden="true" />
          {editing ? "declared · edit or delete" : "declared"}
        </li>
      )}
      {groupBy === "environment" && (
        <li>
          <span className="topo-key-line runs-on" aria-hidden="true" />
          runs on
        </li>
      )}
      {groupBy === "system" && (
        <li>
          <span className="topo-key-box system" aria-hidden="true" />
          system
        </li>
      )}
      {critical && (
        <li>
          <span className="topo-key-box critical" aria-hidden="true" />
          criticality
        </li>
      )}
      {!editing && (
        <>
          <li>
            <span className="topo-key-box blast" aria-hidden="true" />
            would break
          </li>
          <li>
            <span className="topo-key-box cause" aria-hidden="true" />
            possible cause
          </li>
          {fresh && (
            <li>
              <span className="topo-key-box new" aria-hidden="true" />
              new on the map
            </li>
          )}
          {quiet && (
            <li>
              <span className="topo-key-box quiet" aria-hidden="true" />
              quiet · no calls now
            </li>
          )}
        </>
      )}
    </ul>
  );
}

/** Props for {@link HiddenTray}. */
interface HiddenTrayProps {
  /** The hidden blocks. */
  hidden: TopologyHiddenNode[];
  /** Brings one back, in edit mode; null outside it. */
  onShow: ((id: string) => void) | null;
}

/** The blocks someone hid, under the map, each with Show in edit mode; nothing when none is hidden. */
function HiddenTray({ hidden, onShow }: HiddenTrayProps) {
  if (hidden.length === 0) {
    return null;
  }

  return (
    <section className="topo-hidden" aria-label="Hidden blocks">
      <h3>
        <TopologyIcon name="hide" />
        Hidden · {hidden.length}
        <HelpTip label="hidden blocks">
          Blocks someone hid from the map, with their edges. They still send telemetry and keep their alerts. In edit
          mode, Show brings one back.
        </HelpTip>
      </h3>
      <ul>
        {hidden.map((one) => (
          <li key={one.id}>
            <span title={one.label}>{one.name}</span>
            {onShow && (
              <button type="button" aria-label={`Show ${one.name}`} onClick={() => onShow(one.id)}>
                Show
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
