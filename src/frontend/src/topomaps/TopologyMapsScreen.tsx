import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";

import { api } from "../api/client";
import type { TopologyMapSummary } from "../api/types";
import { useAssistantPage } from "../assistant";
import { useMayEdit } from "../session/useMayEdit";
import { useMayView } from "../session/useMayView";
import { carryTime } from "../time/carryTime";
import { BusyBox } from "../ui/BusyBox";
import { HelpTip } from "../ui/HelpTip";
import { ScreenBar } from "../ui/ScreenBar";
import { useViewMode } from "../ui/ViewToggle";
import { NewMapForm } from "./NewMapForm";
import { topologyMapsAssistant } from "./TopologyMapsScreen.assistant";
import "./topomaps.css";

/**
 * The topology maps (ADR 0078), at `/topology`: it opens the first map at once, keeping the range, so the menu's
 * Topology lands on a map. With none yet it says what a topology map is, and offers to make one or to grow one from
 * the dependency map.
 *
 * @returns The screen.
 */
export function TopologyMapsScreen() {
  const [maps, setMaps] = useState<TopologyMapSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const { search } = useLocation();
  const [params] = useSearchParams();
  const mayEdit = useMayEdit("topology-maps");
  // The dependency map is an area of its own (ADR 0079): the way to it shows only to those it opens to.
  const mayDependencies = useMayView("topology");
  const [mode] = useViewMode();

  useAssistantPage(topologyMapsAssistant, maps, null);

  useEffect(() => {
    const controller = new AbortController();

    api.topologyMaps(controller.signal).then(
      (list) => {
        if (controller.signal.aborted) {
          return;
        }

        const first = list[0];

        if (first) {
          // Replaced, so Back from the map leaves Topology instead of landing here and being sent on again.
          navigate(`/topology/${encodeURIComponent(first.id)}${search}`, { replace: true });
        } else {
          setMaps(list);
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(failure instanceof Error ? failure.message : String(failure));
        }
      },
    );

    return () => controller.abort();
    // Read once as the page opens: the address it was opened with is where the first map opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="tm-page" data-view={mode}>
      <ScreenBar trail={[{ label: "Topology" }]} view />
      {error ? (
        <p className="tm-error" role="alert">
          The topology maps could not be read: {error}
        </p>
      ) : maps === null ? (
        <BusyBox message="Reading the topology maps…" variant="inline" />
      ) : (
        <section className="tm-empty" aria-labelledby="tm-empty-title" data-assistant-part="empty">
          <h1 id="tm-empty-title">
            No topology map yet
            <HelpTip label="Topology maps">
              A topology map is the architecture as you mean it, kept by hand: zones, blocks, and lines. Linked blocks
              show their health live from telemetry; the map changes only when someone edits it.
            </HelpTip>
          </h1>
          <p>
            Draw your architecture as you mean it, including what telemetry never sees, such as a firewall or a vendor.
            Blocks linked to the dependency map show their health and figures live.
          </p>
          <div className="tm-empty-actions" data-assistant-part="new">
            {mayEdit ? (
              <NewMapForm />
            ) : (
              <p className="tm-faint">Making a map needs Edit on the Topology maps area. Ask an Admin for it.</p>
            )}
            {mayDependencies && (
              <Link className="tm-button" to={carryTime("/dependencies", params)}>
                Add from the dependency map
              </Link>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
