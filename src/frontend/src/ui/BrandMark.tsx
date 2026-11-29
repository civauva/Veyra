import { useId } from "react";

import { ribbon, ribbonInLockup, wordmark, wordmarkInLockup } from "./brandPaths";

/** Props for {@link BrandMark}. */
interface BrandMarkProps {
  /**
   * `lockup` for the ribbon beside the wordmark, as in a sidebar and on the sign-in card; `mark` for the ribbon alone,
   * for compact places such as a collapsed sidebar. Defaults to `lockup`.
   */
  variant?: "lockup" | "mark";
  /** The height in pixels; the width follows the mark's proportions. Defaults to 24. */
  height?: number;
  /** A class for the picture. */
  className?: string;
}

/** The lockup's box, as the brand kit's sidebar logo draws it. */
const lockupBox = { width: 675, height: 170 };

/** The ribbon's own box, with a little room around its ends. */
const markBox = { x: 12, y: 18, width: 740, height: 350 };

/**
 * The Veyra mark from the brand kit (VEY-92): the signal ribbon in its cyan-to-blue gradients and, in the lockup, the
 * rounded wordmark, which takes the colour of the text around it so it reads on navy and on white alike. Decorative:
 * the link or heading it sits in carries the words.
 */
export function BrandMark({ variant = "lockup", height = 24, className }: BrandMarkProps) {
  // Each mark on a page needs gradients of its own: two marks sharing ids would paint with one another's.
  const prefix = `brand-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const lockup = variant === "lockup";
  const box = lockup ? lockupBox : markBox;
  const viewBox = lockup ? `0 0 ${box.width} ${box.height}` : `${markBox.x} ${markBox.y} ${box.width} ${box.height}`;
  const parts = ribbon.map((part) => <path key={part.name} fill={`url(#${prefix}-${part.name})`} d={part.d} />);

  return (
    <svg
      className={className ? `brand-mark ${className}` : "brand-mark"}
      width={Math.round((height * box.width) / box.height)}
      height={height}
      viewBox={viewBox}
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
      </defs>
      {lockup ? (
        <>
          <g transform={ribbonInLockup}>{parts}</g>
          <path fill="currentColor" transform={wordmarkInLockup} d={wordmark} />
        </>
      ) : (
        parts
      )}
    </svg>
  );
}
