import { Link } from "react-router";

import { FigureTag } from "../assistant";
import { formatShare, shareTone } from "./metricFormat";

/** Props for {@link Ring}. */
interface RingProps {
  /** The share in use, from 0 to 1; null when unknown. */
  share: number | null;
  /** What it measures, for example `CPU`. */
  label: string;
  /** A line under the label, for example `10.9 of 16 GB`. */
  detail: string;
  /** The colour, where a rule's own levels decide it; by default amber from 75 % and red from 90 %. */
  tone?: "ok" | "warn" | "bad";
  /**
   * Where the ring leads: the area or the instrument it sums up (ADR 0058, "a figure opens the instrument or area it
   * sums up"), with the time range. Left out inside a card that is one link already.
   */
  to?: string;
  /** What a click opens, as "Open CPU and memory"; read after the figure. */
  says?: string;
  /** Its figure in the page's Assistant entry, which tags and outlines it (ADR 0070). */
  assistant?: string;
}

const radius = 31;
const circumference = 2 * Math.PI * radius;

/**
 * A ring that fills with a share: green, amber from 75 %, red from 90 %, like the disk bars. The number in the middle
 * and the label say the same in words. With `to`, the ring is a link to what it sums up.
 */
export function Ring({ share, label, detail, tone, to, says, assistant }: RingProps) {
  const filled = share === null ? 0 : Math.min(Math.max(share, 0), 1) * circumference;
  const body = (
    <>
      <span className={`usage-ring ${tone ?? shareTone(share)}`}>
        <svg width="74" height="74" viewBox="0 0 74 74" aria-hidden="true">
          <circle className="ring-track" cx="37" cy="37" r={radius} />
          <circle
            className="ring-fill"
            cx="37"
            cy="37"
            r={radius}
            strokeDasharray={`${filled} ${circumference}`}
            transform="rotate(-90 37 37)"
          />
        </svg>
        <b>{formatShare(share)}</b>
      </span>
      <span className="usage-ring-label">
        {assistant && <FigureTag figure={assistant} />}
        {label}
      </span>
      <em>{detail}</em>
    </>
  );

  if (to) {
    return (
      <Link
        className="ring-box ring-link"
        data-figure
        data-assistant-figure={assistant}
        to={to}
        aria-label={`${label} ${formatShare(share)}${detail ? `, ${detail}` : ""}: ${says ?? "Open it"}`}
        title={says}
      >
        {body}
      </Link>
    );
  }

  return (
    <div className="ring-box" data-figure data-assistant-figure={assistant}>
      {body}
    </div>
  );
}
