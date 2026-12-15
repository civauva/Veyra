import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";

import type { HomeAlert, OverviewTile } from "../api/types";
import { useShell } from "../app/shellContext";
import { useIsAdmin } from "../session/useIsAdmin";
import { useViewMode } from "../ui/ViewToggle";
import { HiddenPanels, PanelsToggle, useEmptyPanels } from "../session/EmptyPanels";
import { BusyBox } from "../ui/BusyBox";
import { ScreenBar } from "../ui/ScreenBar";
import { useZoom } from "../ui/useZoom";
import { DataFlowTools, DataFlowView } from "../dataflow/DataFlowView";
import { TopologyMap } from "../topology/TopologyMap";
import {
  addTile,
  moveTile,
  removeTile,
  resizeTile,
  sameBoard,
  setTileHeight,
  simpleBoard,
  tilesToAdd,
  veyraBoard,
} from "./boardModel";
import { AddTiles, CustomizeBar, TileTools } from "./Customize";
import { OverviewBoard } from "./OverviewBoard";
import { useExpanded, type ExpandedTile } from "./useExpanded";
import { useOverviewLayout } from "./useOverviewLayout";
import { useTileAccess } from "./useTileAccess";
import { ComingUp } from "./ComingUp";
import { HeadlineHero } from "./HeadlineHero";
import { ProblemCards } from "./ProblemCards";
import { useHeadline } from "./useHeadline";
import "./headline.css";
import "./overview.css";

export { availabilityWords } from "./OverviewTiles";

/**
 * The Overview (VEY-69, reference screenshot 5; ADR 0023): the whole environment on one screen, as a board of tiles
 * (ADR 0046). The Simple view shows Veyra's own board of one list: every thing that needs you, of any kind, and how
 * many more are fine (ADR 0082). The Advanced view shows the person's own board, the default an Admin set, or
 * Veyra's, and Customize arranges all of it: which tiles, their sizes from those each is made for, and their order.
 * It is one page: the dependency map and the data flow are tiles too, and expand over it in place. The server works
 * out every figure, order, and filter; the screen lays them out. Tiles with nothing in the range are hidden unless
 * the person shows them all (ADR 0054); Customize shows every tile, so each can be arranged.
 */
export function OverviewScreen() {
  const { status } = useShell();
  const [mode] = useViewMode();
  const [expanded, expand, close] = useExpanded();
  const environment = status.environment;
  // Kept between renders while the snapshot stands, so what reads it, such as the Assistant, sees one list.
  const alerts = useMemo(() => (status.snapshot?.alerts ?? []).filter((alert) => alert.n !== null), [status.snapshot]);
  const layouts = useOverviewLayout(mode === "advanced");
  // A tile whose area the person's teams do not open is left out, and reads nothing (ADR 0047).
  const may = useTileAccess();
  // The board being arranged; null outside Customize.
  const [draft, setDraft] = useState<OverviewTile[] | null>(null);
  // The map and the data flow are Advanced tiles; Simple keeps to its short board, without the topology (VEY-147).
  const open = mode === "advanced" && expanded !== null && may(expanded) ? expanded : null;
  const customizing = draft !== null && mode === "advanced" && open === null;
  const { panels } = useEmptyPanels();
  const page = useRef<HTMLElement>(null);
  const { headline, error: headlineError, refresh, answered } = useHeadline(environment, mode, true);
  // Until the verdict first answers, what lies below it is laid out out of sight, so the verdict arriving moves
  // nothing (VEY-171).
  const opening = !customizing && !answered;

  if (open) {
    return <Expanded tile={open} onClose={close} />;
  }

  return (
    <main ref={page} className="ov" data-view={mode} data-panels={customizing ? "all" : panels}>
      <ScreenBar trail={[{ label: "Overview" }, ...(customizing ? [{ label: "Customize" }] : [])]} view>
        {!customizing && <PanelsToggle />}
      </ScreenBar>
      {customizing ? null : headline ? (
        <>
          <HeadlineHero headline={headline} environment={environment} />
          <ProblemCards headline={headline} advanced={mode === "advanced"} onChanged={refresh} />
        </>
      ) : headlineError ? (
        <p className="cn-error" role="alert">
          The verdict could not be read: {headlineError}
        </p>
      ) : (
        <BusyBox message="Reading how things stand…" />
      )}

      <div className="hl-below" data-waiting={opening ? "true" : undefined} aria-hidden={opening ? true : undefined}>
        <div className="hl-section">
          <h2>{customizing ? "Arrange the board" : "Everything"}</h2>
          {mode === "advanced" && !customizing && (
            <button
              type="button"
              className="button ov-customize"
              onClick={() => setDraft((layouts.layout?.tiles ?? veyraBoard).filter((tile) => may(tile.tile)))}
            >
              Customize
            </button>
          )}
        </div>

        {!layouts.answered ? (
          // A first visit waits for the person's board, so no other board is drawn and then swapped (VEY-171).
          <BusyBox message="Opening the overview…" />
        ) : customizing ? (
          <Arranging
            draft={draft}
            onChange={setDraft}
            onDone={() => setDraft(null)}
            alerts={alerts}
            layouts={layouts}
          />
        ) : (
          <OverviewBoard
            tiles={(mode === "simple" ? simpleBoard : (layouts.layout?.tiles ?? veyraBoard)).filter((tile) =>
              may(tile.tile),
            )}
            alerts={alerts}
            onExpand={expand}
          />
        )}
        {!customizing && headline && <ComingUp items={headline.comingUp} />}
        {mode === "advanced" && !customizing && may("dataFlow") && (
          <button type="button" className="hl-veyra advanced-only" onClick={() => expand("dataFlow")}>
            <span aria-hidden="true">›</span> Veyra itself: ingestion, collectors, and the data flow
          </button>
        )}
      </div>
      {!customizing && <HiddenPanels root={page} />}
    </main>
  );
}

/** Props for {@link Expanded}. */
interface ExpandedProps {
  /** The tile grown over the Overview. */
  tile: ExpandedTile;
  /** Returns to the board. */
  onClose: () => void;
}

/**
 * A tile grown over the whole Overview (ADR 0046): the dependency map with its controls and side panel, observed only
 * (ADR 0078), or the data flow with its legend and Veyra's background work. Close, Escape, or the browser's Back return
 * to the board in the same range. Escape closes it from the page or the header; inside the map and the flow it stays
 * theirs.
 */
function Expanded({ tile, onClose }: ExpandedProps) {
  const [params] = useSearchParams();
  // The board in the same range, which the trail's Overview links to, as Close goes back to it (VEY-169).
  const board = useMemo(() => {
    const rest = new URLSearchParams(params);
    rest.delete("expand");
    rest.delete("tab");
    const search = rest.toString();

    return search ? `/?${search}` : "/";
  }, [params]);
  const [paused, setPaused] = useState(false);
  const flowZoom = useZoom();
  const map = tile === "topology";
  const name = map ? "Dependency map" : "Data flow";

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;

      // Only from the page itself or the header: inside the map or the flow, Escape closes their own tips and panels.
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        (target === null || target === document.body || target.closest(".ov-head") !== null)
      ) {
        onClose();
      }
    };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <main className="ov ov-expanded" data-view="advanced">
      <ScreenBar trail={[{ label: "Overview", to: board }, { label: name }]} view />
      <header className="ov-head">
        <div>
          <h1>{name}</h1>
          <p>
            {map
              ? "Every block in this environment and who depends on whom."
              : "How telemetry moves through Veyra itself."}
          </p>
        </div>
        {!map && <DataFlowTools paused={paused} onPausedChange={setPaused} zoom={flowZoom} />}
        <button type="button" className="button ov-close" onClick={onClose}>
          Close
        </button>
      </header>
      {map ? <TopologyMap /> : <DataFlowView paused={paused} zoom={flowZoom} />}
    </main>
  );
}

/** Props for {@link Arranging}. */
interface ArrangingProps {
  /** The board being arranged. */
  draft: OverviewTile[];
  /** Changes the board being arranged. */
  onChange: (tiles: OverviewTile[]) => void;
  /** Leaves Customize. */
  onDone: () => void;
  /** The open alerts, for the board under the tools. */
  alerts: HomeAlert[];
  /** The saved layout and what changes it. */
  layouts: ReturnType<typeof useOverviewLayout>;
}

/**
 * The board in Customize (ADR 0046): every tile drawn at its new size with its tools over it, Add a tile beside the
 * board, and the bar that saves or drops the changes. Nothing is saved until Save.
 */
function Arranging({ draft, onChange, onDone, alerts, layouts }: ArrangingProps) {
  const admin = useIsAdmin();
  const may = useTileAccess();
  const catalog = (layouts.layout?.catalog ?? []).filter((kind) => may(kind.id));
  const most = layouts.layout?.most ?? 16;
  const saved = (layouts.layout?.tiles ?? veyraBoard).filter((tile) => may(tile.tile));

  const finish = (done: Promise<boolean>) => {
    void done.then((ok) => {
      if (ok) {
        onDone();
      }
    });
  };

  return (
    <>
      <CustomizeBar
        count={draft.length}
        most={most}
        changed={!sameBoard(draft, saved)}
        saving={layouts.saving}
        error={layouts.error}
        admin={admin}
        own={layouts.layout?.source === "own"}
        onCancel={onDone}
        onSave={() => finish(layouts.save(draft))}
        onSaveDefault={() => finish(layouts.saveDefault(draft))}
        onReset={() => finish(layouts.reset())}
      />
      <div className="ov-arranging">
        <OverviewBoard
          tiles={draft}
          alerts={alerts}
          tools={(tile, index) => (
            <TileTools
              tile={tile}
              index={index}
              count={draft.length}
              sizes={catalog.find((kind) => kind.id === tile.tile)?.sizes ?? [tile.size]}
              heights={catalog.find((kind) => kind.id === tile.tile)?.heights ?? []}
              onResize={(size) => onChange(resizeTile(draft, index, size))}
              onHeight={(height) => onChange(setTileHeight(draft, index, height))}
              onMove={(by) => onChange(moveTile(draft, index, by))}
              onDrop={(from) => {
                const moved = draft[from];

                if (moved) {
                  const rest = removeTile(draft, from);
                  onChange([...rest.slice(0, index), moved, ...rest.slice(index)]);
                }
              }}
              onRemove={() => onChange(removeTile(draft, index))}
            />
          )}
        />
        <AddTiles
          kinds={tilesToAdd(draft, catalog)}
          full={draft.length >= most}
          onAdd={(kind) => onChange(addTile(draft, kind))}
        />
      </div>
    </>
  );
}
