import type { AlertDetails, AlertDisk } from "../api/types";
import { HelpTip } from "../ui/HelpTip";
import { DiskBars } from "./AlertBreakdowns";
import { spokenName } from "./ruleWords";

/** Props for {@link HostDisks}. */
interface HostDisksProps {
  /** The disk alert. */
  alert: AlertDetails;
  /** Its disk, with the host's other disks. */
  disk: AlertDisk;
}

/**
 * Every disk of the alert's host as it is now, fullest first, with the alert's own disk marked, so a person sees
 * whether it is one disk or the whole host. The bars are the shared ranked bars (ADR 0058); each opens the host's
 * resources.
 */
export function HostDisks({ alert, disk }: HostDisksProps) {
  return (
    <section className="glass alert-panel" aria-labelledby="alert-host-disks">
      <div className="alert-name">
        <h2 id="alert-host-disks" className="cap">
          Disks of {spokenName("host", alert.block.name)}
        </h2>
        <HelpTip label={`Disks of ${spokenName("host", alert.block.name)}`}>
          Every disk of the host as it is now, fullest first, with this alert&apos;s disk marked, and when each is full
          at the pace of its last day. It shows whether one disk fills up or the whole host. A bar opens the host&apos;s
          resources.
        </HelpTip>
      </div>
      {disk.disks.length === 0 ? (
        <p className="fine">{spokenName("host", alert.block.name)} sent no disk figures in the last 15 minutes.</p>
      ) : (
        <DiskBars alert={alert} disk={disk} />
      )}
      <p className="fine">Each disk is watched on its own: for the share in use, and for how soon it is full.</p>
    </section>
  );
}
