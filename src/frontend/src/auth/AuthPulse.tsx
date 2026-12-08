import { useId } from "react";

/** The picture's box: two heartbeats side by side, so the trace reads as a monitor's line rather than one blip. */
const box = { width: 600, height: 140 };

/**
 * One heartbeat, 300 wide, on a baseline at 80: a small rise, the sharp spike and its dip, and a slow wave after it.
 * Drawn with curves so the line looks traced rather than ruled.
 */
function beat(x: number): string {
  return (
    `H${x + 62} C${x + 72} 80 ${x + 76} 66 ${x + 86} 66 C${x + 96} 66 ${x + 100} 80 ${x + 110} 80 ` +
    `H${x + 126} L${x + 134} 94 L${x + 148} 18 L${x + 162} 120 L${x + 172} 80 ` +
    `H${x + 192} C${x + 206} 80 ${x + 212} 58 ${x + 228} 58 C${x + 244} 58 ${x + 250} 80 ${x + 262} 80 H${x + 300}`
  );
}

/** The whole trace, left edge to right edge. */
const trace = `M0 80 ${beat(0)} ${beat(300)}`;

/**
 * The heartbeat of the sign-in page's brand side (VEY-213): a faint monitor grid, the trace in the brand's cyan-to-blue,
 * and a bright, glowing stretch of it with a white head running along the line from left to right, as a signal does. The ends fade into
 * the navy. With reduced motion the whole trace stands still, fully lit. Decorative, so screen readers skip it.
 */
export function AuthPulse() {
  // Each picture needs its own gradients, mask, and glow: two on a page sharing ids would paint with one another's.
  const prefix = `auth-pulse-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;

  return (
    <svg
      className="auth-pulse"
      viewBox={`0 0 ${box.width} ${box.height}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={`${prefix}-ink`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#08f1ef" />
          <stop offset="0.5" stopColor="#05d8f4" />
          <stop offset="1" stopColor="#1f7bff" />
        </linearGradient>
        <linearGradient id={`${prefix}-fade`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.12" stopColor="#fff" />
          <stop offset="0.88" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id={`${prefix}-mask`}>
          <rect width={box.width} height={box.height} fill={`url(#${prefix}-fade)`} />
        </mask>
        <pattern id={`${prefix}-grid`} width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M20 0 H0 V20" className="auth-pulse-grid" />
        </pattern>
        <filter id={`${prefix}-glow`} x="-10%" y="-40%" width="120%" height="180%">
          <feGaussianBlur stdDeviation="5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <g mask={`url(#${prefix}-mask)`}>
        <rect width={box.width} height={box.height} fill={`url(#${prefix}-grid)`} />
        <path className="auth-pulse-trace" d={trace} pathLength={1000} stroke={`url(#${prefix}-ink)`} />
        <path
          className="auth-pulse-signal"
          d={trace}
          pathLength={1000}
          stroke={`url(#${prefix}-ink)`}
          filter={`url(#${prefix}-glow)`}
        />
        <path className="auth-pulse-head" d={trace} pathLength={1000} filter={`url(#${prefix}-glow)`} />
      </g>
    </svg>
  );
}
