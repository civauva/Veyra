import type { IncidentItem } from "../api/types";
import { HelpTip } from "../ui/HelpTip";
import { quietMarkWords } from "./incidentWords";
import "./incidents.css";

/** Props for {@link IncidentQuietMark}. */
export interface IncidentQuietMarkProps {
  /** The incident, as the list of incidents gives it. */
  incident: IncidentItem;
}

/**
 * The mark of a quiet incident in a list of incidents, in every look (ADR 0064): "Quiet · resolves at 10:47", in the
 * time zone the app shows times in, with a question mark saying what quiet means. Nothing for an incident with an open
 * alert, or one that resolved. The server says which incident is quiet and when it resolves; the list only draws it.
 *
 * @param props - The incident.
 * @returns The mark, or nothing.
 */
export function IncidentQuietMark({ incident }: IncidentQuietMarkProps) {
  const words = quietMarkWords(incident);

  if (!words) {
    return null;
  }

  return (
    <span className="inc-quiet-mark">
      <span className="inc-quiet-dot" aria-hidden="true" />
      <span>{words}</span>
      <HelpTip label="Quiet">
        No alert of this incident has fired for a while, so it is quiet: it resolves on its own at the time shown unless
        one comes back. If one does, it is open again, and the alert stays part of this incident and its messages.
      </HelpTip>
    </span>
  );
}
