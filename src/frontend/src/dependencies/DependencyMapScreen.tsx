import { useCallback } from "react";
import { Link, useSearchParams } from "react-router";

import { useAssistantPage } from "../assistant/assistantStore";
import { carryTime } from "../time/carryTime";
import { TopologyMap, type TopologyPick } from "../topology/TopologyMap";
import { HelpTip } from "../ui/HelpTip";
import { ScreenBar } from "../ui/ScreenBar";
import { useViewMode } from "../ui/ViewToggle";
import { AddToTopology } from "./AddToTopology";
import { dependencyMapAssistant, type DependencyMapPage } from "./DependencyMapScreen.assistant";
import "./dependencies.css";

/** The page the Assistant explains: the map is read by the map itself. */
const page: DependencyMapPage = {};

/**
 * The dependency map's own page (ADR 0078): what Veyra sees calling what over the range, apart from the topology maps
 * people keep. A selected block or group can be added to a topology map from its side panel.
 *
 * @returns The page.
 */
export function DependencyMapScreen() {
  const [params] = useSearchParams();
  const [mode] = useViewMode();
  // A new pick starts a fresh sheet, so a choice made for one block is not carried to the next.
  const addTo = useCallback((pick: TopologyPick) => <AddToTopology key={pick.ids.join(",")} pick={pick} />, []);

  useAssistantPage(dependencyMapAssistant, page, null);

  return (
    <main className="dm" data-view={mode}>
      <ScreenBar trail={[{ label: "Dependency map" }]} view />
      <header className="dm-head" data-assistant-part="head">
        <div>
          <h1>
            Dependency map
            <HelpTip label="the dependency map">
              Every block seen in the range and who calls whom, from traces, metrics, and agents. It is never drawn by
              hand: it changes as your systems do. To keep a designed map with zones and blocks telemetry cannot see,
              add parts of this one to a topology map.
            </HelpTip>
          </h1>
          <p>What Veyra sees calling what. Select a block to add it to a topology map.</p>
        </div>
        <Link className="button" to={carryTime("/topology", params)}>
          Topology maps →
        </Link>
      </header>
      <div className="dm-map" data-assistant-part="map">
        <TopologyMap pickAction={addTo} />
      </div>
    </main>
  );
}
