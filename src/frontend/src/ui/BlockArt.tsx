import { useId, type ReactNode } from "react";

import "./blockArt.css";

/** What a drawing shows: one kind of thing Veyra watches or raises. */
export type BlockArtKind =
  "database" | "host" | "container" | "service" | "job" | "check" | "trace" | "incident" | "alert" | "integration";

/** How the thing stands, which colours its lit seams: fine, a caution, or a warning. */
export type BlockArtTone = "ok" | "warn" | "bad";

/** Props for {@link BlockArt}. */
interface BlockArtProps {
  /** What to draw. */
  kind: BlockArtKind;
  /** How it stands. */
  tone: BlockArtTone;
  /** How large: the card at the head of a screen, beside a heading, or at the start of a row. */
  size?: "large" | "medium" | "small";
}

/** The parts every drawing is made of, with the IDs of its own gradients. */
interface Paint {
  /** The body, dark at its edges and light in its middle. */
  body: string;
  /** A top face, light above and darker below. */
  top: string;
  /** A side in shade. */
  side: string;
  /** A sphere's shading. */
  orb: string;
  /** Metal, for a plug's prongs. */
  metal: string;
  /** The soft blur under a lit seam. */
  blur: string;
}

/** A lit seam: blurred for its glow, then sharp. */
function seam(paint: Paint, d: string, width = 1.6): ReactNode {
  return (
    <>
      <path d={d} fill="none" stroke="var(--art-lit)" strokeWidth={3.2} filter={paint.blur} />
      <path d={d} fill="none" stroke="var(--art-lit)" strokeWidth={width} />
    </>
  );
}

/** An isometric block: its two sides and its top face. */
function block(paint: Paint, cx: number, top: number, half: number, height: number): ReactNode {
  const slope = half * 0.5;

  return (
    <>
      <path d={`M${cx - half} ${top}l${half} ${slope}v${height}l-${half} -${slope}z`} fill={paint.side} />
      <path d={`M${cx} ${top + slope}l${half} -${slope}v${height}l-${half} ${slope}z`} fill={paint.body} />
      <path
        d={`M${cx - half} ${top}l${half} -${slope} ${half} ${slope} -${half} ${slope}z`}
        fill={paint.top}
        stroke="var(--art-rim)"
      />
    </>
  );
}

/** Each drawing, on a 120 by 160 grid, as the renders the maintainer chose show them (VEY-88). */
const drawings: Record<BlockArtKind, (paint: Paint) => ReactNode> = {
  database: (paint) => (
    <>
      {[120, 92, 64].map((y) => (
        <g key={y}>
          <path d={`M14 ${y - 26}v26c0 8 20.6 14 46 14s46-6 46-14v-26`} fill={paint.body} />
          {seam(paint, `M14 ${y}c0 8 20.6 14 46 14s46-6 46-14`, 1.4)}
          <circle cx="88" cy={y - 8} r="2" fill="var(--art-lit)" />
        </g>
      ))}
      <ellipse cx="60" cy="38" rx="46" ry="14" fill={paint.top} stroke="var(--art-rim)" />
    </>
  ),
  host: (paint) => (
    <>
      {[112, 84, 56].map((y) => (
        <g key={y}>
          <path d={`M14 ${y}l46 14 46-14v18l-46 14-46-14z`} fill={paint.body} />
          <path d={`M14 ${y}l46-14 46 14-46 14z`} fill={paint.top} stroke="var(--art-rim)" />
          {seam(paint, `M14 ${y + 18}l46 14 46-14`, 1.4)}
          <circle cx="30" cy={y + 12} r="2" fill="var(--art-lit)" />
          <circle cx="37" cy={y + 14} r="2" fill="var(--art-lit)" opacity="0.6" />
        </g>
      ))}
    </>
  ),
  container: (paint) => (
    <>
      <path d="M10 58l50 18v52l-50-18z" fill={paint.side} />
      <path d="M60 76l50-18v52l-50 18z" fill={paint.body} />
      <path d="M10 58l50-18 50 18-50 18z" fill={paint.top} stroke="var(--art-rim)" />
      {[0, 1, 2, 3, 4, 5].map((k) => (
        <path key={`r${k}`} d={`M${66 + k * 7} ${74 - k * 2.5}v50`} stroke="var(--art-rim)" strokeWidth="2" />
      ))}
      {[0, 1, 2, 3, 4].map((k) => (
        <path
          key={`l${k}`}
          d={`M${16 + k * 8} ${62 + k * 3}v50`}
          stroke="var(--art-rim)"
          strokeWidth="1.4"
          opacity="0.6"
        />
      ))}
      {seam(paint, "M10 110l50 18 50-18")}
      {seam(paint, "M60 76v52", 1)}
    </>
  ),
  // An orb with a ring around it; the ring's far half passes behind the orb.
  service: (paint) => (
    <g transform="rotate(-14 60 84)">
      <path
        d="M8 84a52 12 0 0 1 104 0"
        fill="none"
        stroke="var(--art-lit)"
        strokeWidth="3.2"
        opacity="0.5"
        filter={paint.blur}
      />
      <path d="M8 84a52 12 0 0 1 104 0" fill="none" stroke="var(--art-lit)" strokeWidth="1.6" opacity="0.8" />
      <circle cx="60" cy="84" r="38" fill={paint.orb} transform="rotate(14 60 84)" />
      {seam(paint, "M8 84a52 12 0 0 0 104 0", 1.9)}
    </g>
  ),
  // Parcels on a lit conveyor.
  job: (paint) => (
    <>
      <path d="M8 104l52 18 52-18-52-18z" fill={paint.top} stroke="var(--art-rim)" />
      <path d="M8 104v8l52 18v-8zM60 122v8l52-18v-8z" fill={paint.body} />
      {seam(paint, "M20 104l40 14 40-14", 1.2)}
      {block(paint, 34, 82, 11, 16)}
      {block(paint, 60, 72, 11, 16)}
      {seam(paint, "M49 88l11 3.9 11-3.9", 1.2)}
      {block(paint, 86, 82, 11, 16)}
      <path d="M44 66l8 -3M70 66l8 3" stroke="var(--art-lit)" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  trace: (paint) => (
    <>
      <path d="M14 120l46 14 46-14-46-14z" fill={paint.top} stroke="var(--art-rim)" />
      {(
        [
          [22, 34, 70],
          [34, 50, 52],
          [46, 66, 40],
          [40, 82, 30],
        ] as const
      ).map(([x, y, width], k) => (
        <rect
          key={k}
          x={x}
          y={y}
          width={width}
          height="10"
          rx="3"
          fill={k === 2 ? "var(--art-lit)" : paint.body}
          opacity={k === 2 ? 0.9 : 1}
          stroke="var(--art-rim)"
        />
      ))}
      {seam(paint, "M27 44v8h7M39 60v8h7M51 76v8h-6", 1.2)}
      <path d="M60 92v20" stroke="var(--art-lit)" strokeWidth="1.2" strokeDasharray="2 3" />
    </>
  ),
  incident: (paint) => (
    <>
      <path d="M30 118h60l-6-14H36z" fill={paint.body} />
      <path d="M38 104c0-34 10-56 22-56s22 22 22 56z" fill={paint.side} stroke="var(--art-rim)" />
      <path d="M44 104c0-28 7-46 16-46" fill="none" stroke="var(--art-top)" strokeWidth="3" opacity="0.6" />
      {seam(paint, "M38 104h44", 2)}
      <circle cx="60" cy="74" r="9" fill="var(--art-lit)" filter={paint.blur} />
      <circle cx="60" cy="74" r="5" fill="var(--art-lit)" />
      {seam(paint, "M24 52l-10-6M96 52l10-6M60 34v-12")}
    </>
  ),
  alert: (paint) => (
    <>
      <path
        d="M60 26c-20 0-30 16-30 34v26l-10 14h80l-10-14V60c0-18-10-34-30-34z"
        fill={paint.body}
        stroke="var(--art-rim)"
      />
      <path d="M42 58c0-12 7-22 18-24" fill="none" stroke="var(--art-top)" strokeWidth="3" opacity="0.6" />
      {seam(paint, "M20 100h80", 2)}
      <path d="M50 108a10 10 0 0 0 20 0" fill={paint.top} stroke="var(--art-rim)" />
      <circle cx="60" cy="22" r="4" fill={paint.top} />
      <circle cx="92" cy="36" r="9" fill="var(--art-lit)" filter={paint.blur} />
      <circle cx="92" cy="36" r="5" fill="var(--art-lit)" />
    </>
  ),
  // A shield, an uptime check's, with a check mark lit across its face (VEY-192).
  check: (paint) => (
    <>
      <path d="M60 22l40 14v34c0 28-17 46-40 56-23-10-40-28-40-56V36z" fill={paint.body} stroke="var(--art-rim)" />
      <path d="M60 30l32 11v29c0 22-13 37-32 46z" fill={paint.side} opacity="0.55" />
      <path d="M32 44c0-2 1-3 3-4l25-9" fill="none" stroke="var(--art-top)" strokeWidth="3" opacity="0.6" />
      {seam(paint, "M42 74l13 13 25-27", 3)}
    </>
  ),
  // A plug: its prongs stand on its top face, and its foot is lit where it meets its socket.
  integration: (paint) => (
    <>
      <path d="M30 60v38c0 8 13.4 14 30 14s30-6 30-14V60" fill={paint.body} />
      <ellipse cx="60" cy="60" rx="30" ry="11" fill={paint.top} stroke="var(--art-rim)" />
      {seam(paint, "M30 96c0 8 13.4 14 30 14s30-6 30-14", 2)}
      {[47, 73].map((x) => (
        <g key={x}>
          <ellipse cx={x} cy="60" rx="6" ry="2.4" fill="var(--art-dark)" opacity="0.55" />
          <path
            d={`M${x - 4} 60V28a4 4 0 0 1 8 0v32`}
            fill={paint.metal}
            stroke="var(--art-metal-dark)"
            strokeWidth="0.8"
          />
          <ellipse cx={x} cy="60" rx="4" ry="1.6" fill="var(--art-metal-dark)" />
          <path d={`M${x - 1.5} 30v27`} stroke="#fff" strokeWidth="1.3" opacity="0.55" />
        </g>
      ))}
    </>
  ),
};

/**
 * A drawing of what a screen is about (VEY-88): a database server, a host, a container, a service, a job, an uptime
 * check, a trace, an incident, an alert, or an integration, each a solid shape with lit seams and a glow beneath, as the
 * reference design draws the SQL Server. The seams take its state: the accent when it is fine, amber for a caution, red for a warning.
 * The shapes take the theme's colours: light slate and white in the light theme, dark slate in the dark one.
 * Decorative: the screen's name and state pill say the same in words.
 */
export function BlockArt({ kind, tone, size = "large" }: BlockArtProps) {
  const id = useId();
  const ref = (name: string) => `url(#${id}-${name})`;
  const paint: Paint = {
    body: ref("body"),
    top: ref("top"),
    side: ref("side"),
    orb: ref("orb"),
    metal: ref("metal"),
    blur: ref("blur"),
  };
  const [width, height] = size === "large" ? [96, 128] : size === "medium" ? [72, 96] : [36, 48];

  return (
    <svg className={`block-art ${tone}`} viewBox="0 0 120 160" width={width} height={height} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-body`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="var(--art-dark)" />
          <stop offset="0.45" stopColor="var(--art-light)" />
          <stop offset="1" stopColor="var(--art-dark)" />
        </linearGradient>
        <linearGradient id={`${id}-top`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--art-top)" />
          <stop offset="1" stopColor="var(--art-light)" />
        </linearGradient>
        <linearGradient id={`${id}-side`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--art-light)" />
          <stop offset="1" stopColor="var(--art-dark)" />
        </linearGradient>
        <radialGradient id={`${id}-orb`} cx="0.36" cy="0.3" r="0.78">
          <stop offset="0" stopColor="var(--art-top)" />
          <stop offset="0.55" stopColor="var(--art-light)" />
          <stop offset="1" stopColor="var(--art-dark)" />
        </radialGradient>
        <linearGradient id={`${id}-metal`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="var(--art-metal-dark)" />
          <stop offset="0.5" stopColor="var(--art-metal-light)" />
          <stop offset="1" stopColor="var(--art-metal-dark)" />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="var(--art-lit)" stopOpacity="0.55" />
          <stop offset="1" stopColor="var(--art-lit)" stopOpacity="0" />
        </radialGradient>
        <filter id={`${id}-blur`} x="-50%" y="-200%" width="200%" height="500%">
          <feGaussianBlur stdDeviation="2.4" />
        </filter>
      </defs>
      <ellipse cx="60" cy="146" rx="48" ry="11" fill={ref("glow")} />
      {drawings[kind](paint)}
    </svg>
  );
}
