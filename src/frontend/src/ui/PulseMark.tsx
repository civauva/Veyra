import { useId } from "react";

import { ribbon } from "./brandPaths";

/** Props for {@link PulseMark}. */
interface PulseMarkProps {
  /** `large` for a busy box on its own, `small` beside a line of text in a panel. Defaults to `large`. */
  size?: "large" | "small";
}

/** The ribbon's box, with room around its ends for the round end of the travelling stretch. */
const box = { width: 760, height: 390 };

/** The heights in pixels; the widths follow the mark's proportions. */
const heights = { large: 87, small: 23 };

/**
 * The line through the middle of the ribbon, left end to right end. The lit stretch travels along it, so it follows
 * the strokes rather than sweeping straight across them.
 */
const spine =
  "M18 203 C70 150 120 120 170 130 C240 145 262 250 322 312 C372 352 414 210 452 140 C494 62 520 32 556 36 " +
  "C600 42 622 96 664 136 C694 160 722 166 745 162";

/**
 * The Veyra mark at work (VEY-170): the whole ribbon faint, and a bright stretch of it running along the strokes from
 * left to right, like a signal along a line. The mark itself is never moved, stretched, or given a glow, as the brand
 * kit asks; only how much of it is lit changes. With reduced motion the whole mark stands still in full colour.
 * Decorative: the busy box around it says what is happening.
 */
export function PulseMark({ size = "large" }: PulseMarkProps) {
  // Each mark on a page needs gradients and a mask of its own: two marks sharing ids would paint with one another's.
  const prefix = `pulse-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const height = heights[size];
  const parts = ribbon.map((part) => <path key={part.name} fill={`url(#${prefix}-${part.name})`} d={part.d} />);

  return (
    <svg
      className={`pulse-mark pulse-mark-${size}`}
      width={Math.round((height * box.width) / box.height)}
      height={height}
      viewBox={`0 0 ${box.width} ${box.height}`}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        {ribbon.map((part) => (
          <linearGradient
            key={part.name}
            id={`${prefix}-${part.name}`}
            x1={part.from[0]}
            y1={part.from[1]}
            x2={part.to[0]}
            y2={part.to[1]}
          >
            {part.stops.map((stop) => (
              <stop key={stop.offset} offset={stop.offset} stopColor={stop.color} />
            ))}
          </linearGradient>
        ))}
        <mask id={`${prefix}-lit`} maskUnits="userSpaceOnUse">
          {/* A thick round-ended stroke along the spine: where it is, the lit copy shows through. */}
          <path
            className="pulse-mark-travel"
            d={spine}
            pathLength={100}
            fill="none"
            stroke="#fff"
            strokeWidth={120}
            strokeLinecap="round"
          />
        </mask>
      </defs>
      <g className="pulse-mark-ghost">{parts}</g>
      <g className="pulse-mark-lit" mask={`url(#${prefix}-lit)`}>
        {parts}
      </g>
    </svg>
  );
}
