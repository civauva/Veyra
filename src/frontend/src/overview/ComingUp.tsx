import { Link } from "react-router";

import type { HeadlineComing } from "../api/types";
import { thingPath } from "../things/thingId";
import { HelpTip } from "../ui/HelpTip";

/** Props for {@link ComingUp}. */
export interface ComingUpProps {
  /** What is coming, nearest first, as the server chose it for the view. */
  items: HeadlineComing[];
}

/** A line nearer than this many days is told in the warning colour; later ones stay quiet. */
const nearDays = 7;

/**
 * Coming up (ADR 0081), below everything: what is not a problem yet but will be, such as a disk that fills at its pace
 * or a certificate about to expire, nearest first. Each line opens its host or its check. Nothing when nothing is
 * coming, so a quiet day stays quiet.
 *
 * @param props - The lines.
 * @returns The section, or nothing.
 */
export function ComingUp({ items }: ComingUpProps) {
  if (items.length === 0) {
    return null;
  }

  return (
    <section className="hl-coming" aria-labelledby="hl-coming" data-assistant-part="coming">
      <h2 id="hl-coming">
        Coming up · not yet a problem
        <HelpTip label="Coming up">
          What will become a problem if nothing changes: a disk that will be full within two weeks at the pace of the
          last day, and a certificate that expires within three weeks. What an open alert already says is not repeated
          here. Each line opens its host or its check.
        </HelpTip>
      </h2>
      <ul>
        {items.map((item) => (
          <li key={`${item.kind}-${item.name}-${item.title}`} data-near={item.days < nearDays ? "yes" : "no"}>
            <Link to={hrefOf(item)}>
              <b>{item.title}</b>
              <span>{item.detail}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Where a line leads: its host, or its check. */
function hrefOf(item: HeadlineComing): string {
  return item.thingKind === "check" && item.checkId
    ? `/checks/${encodeURIComponent(item.checkId)}`
    : thingPath({ kind: "host", environment: "", name: item.name });
}
