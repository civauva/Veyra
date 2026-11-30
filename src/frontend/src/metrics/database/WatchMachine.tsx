import { Link } from "react-router";

import { HelpTip } from "../../ui/HelpTip";
import type { WatchMachineState } from "./useWatchMachine";
import "./watchMachine.css";

/** Props for {@link WatchMachine}. */
export interface WatchMachineProps {
  /** The offer and the action, from {@link useWatchMachine}. */
  state: WatchMachineState;
}

/**
 * Offers to watch a SQL Server's machine in one click, through the agent already on it (VEY-107): its memory, disks,
 * network, Event Log errors, and busiest programs, so a low-memory warning can say which program took the memory.
 * Shown to Admins only, and only while the machine is not watched.
 *
 * @param props - The offer and the action.
 * @returns The banner, or nothing.
 */
export function WatchMachine({ state }: WatchMachineProps) {
  const { offer, watching, saving, error, watch } = state;

  if (watching) {
    return (
      <p className="watch-machine done" role="status">
        Veyra now watches <b>{watching}</b>. Its memory, disks, and programs arrive within a minute on{" "}
        <Link to={`/metrics/hosts/${encodeURIComponent(watching)}`}>its page</Link>.
      </p>
    );
  }

  if (!offer) {
    return null;
  }

  return (
    <section className="watch-machine" aria-labelledby="watch-machine">
      <div>
        <h2 id="watch-machine">
          Watch the machine {offer.hostName} too
          <HelpTip label="Watching the machine">
            The agent {offer.agent.name} reads this SQL Server from its own machine. Watching the machine adds its CPU,
            memory, disks, network, Event Log errors, and the programs using most memory and CPU, about 60 series more.
            It changes the agent&apos;s settings, as Watch this host does under Settings, Agents.
          </HelpTip>
        </h2>
        <p>
          The agent already runs there. Then a low-memory warning on the machine says which program took the memory.
        </p>
        {error && (
          <p className="watch-machine-error" role="alert">
            Could not change the agent: {error}
          </p>
        )}
      </div>
      <button type="button" className="watch-machine-button" onClick={watch} disabled={saving}>
        {saving ? "Watching…" : "Watch machine"}
      </button>
    </section>
  );
}
