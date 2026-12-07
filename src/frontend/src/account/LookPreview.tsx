import { useId } from "react";

import type { LookId } from "../api/looks";
import "./lookPreview.css";

/** Props for {@link LookPreview}. */
export interface LookPreviewProps {
  /** The look drawn. */
  look: LookId;
}

/**
 * A look in miniature, for the person picking one (VEY-71): its own home drawn small, so the picture says what the
 * look is before the words do. Console shows its sidebar, tiles, and charts; Forecast its storm, the hours, and what
 * needs you; City its buildings, one on fire, and the calls along the street. Each is drawn in the look's own colours,
 * light or dark as the app is (account.css). The picture is decoration: the option's name and words say the same.
 *
 * @param props - The look.
 */
export function LookPreview({ look }: LookPreviewProps) {
  // Gradients are found by id, and the panel may show the same look twice (Account, Settings), so each gets its own.
  const id = useId().replace(/[^\w-]/g, "");

  return (
    <svg
      className={`look-preview look-preview-${look}`}
      viewBox="0 0 320 132"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      {look === "console" && <ConsoleScene id={id} />}
      {look === "forecast" && <ForecastScene id={id} />}
      {look === "city" && <CityScene id={id} />}
    </svg>
  );
}

/** Props for one look's scene. */
interface SceneProps {
  /** A prefix that keeps this picture's gradient ids its own. */
  id: string;
}

/** Console: the sidebar with its sections, the top bar, a row of tiles, and three panels of lists and charts. */
function ConsoleScene({ id }: SceneProps) {
  const tiles = [0, 1, 2, 3, 4, 5];
  const bars = [30, 34, 36, 38, 36, 32, 26, 22, 20, 22, 26, 30, 34, 38];
  const nav = [
    { y: 34, width: 22, on: true },
    { y: 43, width: 14 },
    { y: 52, width: 16 },
    { y: 61, width: 18 },
    { y: 78, width: 20 },
    { y: 87, width: 26 },
    { y: 96, width: 22 },
    { y: 113, width: 18, alerts: true },
    { y: 122, width: 24 },
  ];

  return (
    <>
      <defs>
        <linearGradient id={`${id}-area`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="lp-stop-accent" stopOpacity="0.35" />
          <stop offset="1" className="lp-stop-accent" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect className="lp-bg" width="320" height="132" />

      <rect className="lp-side" width="58" height="132" />
      <path className="lp-brand" d="M7 13 l3 3 l4 -6 l4 8 l3 -3" />
      <rect className="lp-ink" x="26" y="10" width="22" height="5" rx="2" />
      <rect className="lp-faint" x="6" y="27" width="16" height="2" rx="1" />
      <rect className="lp-faint" x="6" y="71" width="18" height="2" rx="1" />
      <rect className="lp-faint" x="6" y="106" width="14" height="2" rx="1" />
      {nav.map((row) => (
        <g key={row.y}>
          {row.on && <rect className="lp-selected" x="3" y={row.y - 3} width="52" height="8" rx="2" />}
          {row.on && <rect className="lp-accent" x="56" y={row.y - 3} width="2" height="8" />}
          <rect className={row.on ? "lp-accent" : "lp-dim"} x="7" y={row.y - 1} width="4" height="4" rx="1" />
          <rect className={row.on ? "lp-ink" : "lp-dim"} x="14" y={row.y} width={row.width} height="2.5" rx="1" />
          {row.alerts && <circle className="lp-red" cx="44" cy={row.y + 1} r="2.6" />}
          {row.alerts && <circle className="lp-amber" cx="50" cy={row.y + 1} r="2.6" />}
        </g>
      ))}

      <rect className="lp-chip" x="64" y="5" width="40" height="10" rx="3" />
      <circle className="lp-red" cx="96" cy="10" r="1.6" />
      <rect className="lp-chip" x="108" y="5" width="96" height="10" rx="3" />
      <rect className="lp-chip" x="208" y="5" width="40" height="10" rx="3" />
      <rect className="lp-chip" x="252" y="5" width="26" height="10" rx="3" />
      <circle className="lp-chip" cx="290" cy="10" r="5" />
      <circle className="lp-accent" cx="306" cy="10" r="5" />

      <rect className="lp-ink" x="64" y="22" width="66" height="6" rx="2" />
      <rect className="lp-red-soft" x="134" y="22" width="28" height="6" rx="2" />
      <rect className="lp-dim" x="64" y="31" width="104" height="2" rx="1" />

      {tiles.map((n) => {
        const x = 64 + n * 42;
        const warning = n === 0 || n === 4;

        return (
          <g key={n}>
            <rect className={warning ? "lp-tile critical" : "lp-tile"} x={x} y="38" width="38" height="22" rx="3" />
            <rect className="lp-dim" x={x + 4} y="42" width="18" height="2" rx="1" />
            <rect className="lp-ink" x={x + 4} y="47" width={n === 3 ? 20 : 12} height="5" rx="1.5" />
            {n === 3 && <path className="lp-line-accent" d={`M${x + 4} 57 q8 -5 15 0 t15 -2`} />}
            {n === 4 && <path className="lp-line-red" d={`M${x + 4} 57 h20 l3 -6 l2 6 h5`} />}
            {n !== 3 && n !== 4 && <rect className="lp-faint" x={x + 4} y="55" width="22" height="2" rx="1" />}
          </g>
        );
      })}

      <rect className="lp-panel" x="64" y="66" width="80" height="62" rx="3" />
      <rect className="lp-ink" x="69" y="71" width="36" height="3" rx="1" />
      {[0, 1, 2, 3].map((n) => {
        const y = 81 + n * 11;
        const tone = n === 0 ? "lp-red" : n === 1 ? "lp-amber" : "lp-green";

        return (
          <g key={n}>
            <rect className="lp-ink" x="69" y={y} width={n === 0 ? 34 : 26} height="3" rx="1" />
            <rect className="lp-faint" x="69" y={y + 5} width="22" height="2" rx="1" />
            <rect className={`${tone}-soft`} x="112" y={y} width="16" height="5" rx="2.5" />
            <rect className={n < 2 ? tone : "lp-dim"} x="132" y={y} width="8" height="3" rx="1" />
          </g>
        );
      })}

      <rect className="lp-panel" x="150" y="66" width="80" height="62" rx="3" />
      <rect className="lp-ink" x="155" y="71" width="38" height="3" rx="1" />
      <path fill={`url(#${id}-area)`} d="M156 104 C170 86 182 86 192 98 S214 114 226 92 L226 120 L156 120 Z" />
      <path className="lp-line-accent" d="M156 104 C170 86 182 86 192 98 S214 114 226 92" />
      <path className="lp-faint-line" d="M156 120 H226" />

      <rect className="lp-panel" x="236" y="66" width="80" height="62" rx="3" />
      <rect className="lp-ink" x="241" y="71" width="42" height="3" rx="1" />
      {bars.map((height, n) => {
        const x = 242 + n * 5;

        return (
          <g key={n}>
            <rect className="lp-accent" x={x} y={122 - height} width="3.4" height={height} rx="0.8" />
            <rect className="lp-violet" x={x} y={122 - height} width="3.4" height={height * 0.28} rx="0.8" />
          </g>
        );
      })}
    </>
  );
}

/** Forecast: the storm and its figure, the gauges, the hours with now marked, the services, and what needs you. */
function ForecastScene({ id }: SceneProps) {
  const rain = Array.from({ length: 22 }, (_, n) => ({ x: (n * 37) % 330, y: (n * 53) % 140 }));
  const hours = ["moon", "moon", "moon", "rain", "sun", "now", "wind", "wind", "cloud"] as const;
  // Where each tile's gauge marks its figure; the ingest tile has no gauge.
  const gauges = [26, 20, null, 2];

  return (
    <>
      <defs>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="lp-stop-sky-top" />
          <stop offset="1" className="lp-stop-sky-bottom" />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="0.3" cy="0" r="0.7">
          <stop offset="0" className="lp-stop-glow" />
          <stop offset="1" className="lp-stop-glow" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect fill={`url(#${id}-sky)`} width="320" height="132" />
      <rect fill={`url(#${id}-glow)`} width="320" height="132" />
      {rain.map((drop, n) => (
        <path key={n} className="lp-rain" d={`M${drop.x} ${drop.y} l-2 7`} />
      ))}

      <rect className="lp-rail" width="16" height="132" />
      <path className="lp-brand" d="M3 8 l2.5 2.5 l3 -4 l3 5 l2 -2" />
      <rect className="lp-red-soft" x="2.5" y="16" width="11" height="11" rx="3" />
      {[36, 46, 56, 66, 76, 86, 96, 106].map((y) => (
        <rect key={y} className="lp-dim" x="5" y={y} width="6" height="4" rx="1" />
      ))}

      <path className="lp-cloud" d="M27 27 h18 a6 6 0 0 0 0 -12 a8 8 0 0 0 -15 -2 a6 6 0 0 0 -3 14 z" />
      <path className="lp-bolt" d="M37 22 l-5 8 h4 l-2 7 l7 -10 h-4 l2 -5 z" />
      <text className="lp-hero" x="54" y="33">
        5.8<tspan className="lp-hero-unit">%</tspan>
      </text>
      <rect className="lp-dim" x="124" y="10" width="54" height="2.5" rx="1" />
      <rect className="lp-ink" x="124" y="16" width="70" height="7" rx="2" />
      <rect className="lp-dim" x="124" y="27" width="92" height="3" rx="1" />

      {gauges.map((marker, n) => {
        const x = 22 + n * 50;

        return (
          <g key={n}>
            <rect className="lp-card" x={x} y="42" width="46" height="22" rx="4" />
            <rect className="lp-dim" x={x + 4} y="46" width="16" height="2" rx="1" />
            <rect className="lp-ink" x={x + 4} y="50" width={marker === null ? 10 : 18} height="5" rx="1.5" />
            {marker !== null && (
              <>
                <rect className="lp-gauge-green" x={x + 4} y="59" width="14" height="1.6" rx="0.8" />
                <rect className="lp-amber" x={x + 18} y="59" width="10" height="1.6" />
                <rect className="lp-red" x={x + 28} y="59" width="14" height="1.6" rx="0.8" />
                <circle className="lp-marker" cx={x + 4 + marker} cy="59.8" r="2" />
              </>
            )}
          </g>
        );
      })}

      <rect className="lp-card" x="22" y="68" width="196" height="30" rx="4" />
      {hours.map((sky, n) => {
        const x = 26 + n * 21.4;
        const cx = x + 9;

        return (
          <g key={n} className={sky === "now" ? "lp-hour now" : "lp-hour"}>
            {sky === "now" && <rect className="lp-now" x={x} y="70" width="18" height="26" rx="3" />}
            <rect className={sky === "now" ? "lp-ink" : "lp-dim"} x={cx - 3} y="73" width="6" height="2" rx="1" />
            {sky === "moon" && <path className="lp-icon" d={`M${cx + 1} 78 a4 4 0 1 0 3 6 a3.4 3.4 0 0 1 -3 -6 z`} />}
            {sky === "sun" && <circle className="lp-sun" cx={cx} cy="82" r="3" />}
            {sky === "rain" && (
              <path
                className="lp-icon"
                d={`M${cx - 4} 84 h7 a2.4 2.4 0 0 0 0 -5 a3.4 3.4 0 0 0 -6 0 a2.4 2.4 0 0 0 -1 5 z`}
              />
            )}
            {sky === "now" && <path className="lp-bolt" d={`M${cx + 1} 78 l-3 5 h2.4 l-1.2 4 l4 -6 h-2.4 l1.2 -3 z`} />}
            {sky === "wind" && (
              <path className="lp-icon" d={`M${cx - 4} 80 h6 a1.6 1.6 0 1 0 -1.6 -1.6 M${cx - 4} 84 h7`} />
            )}
            {sky === "cloud" && (
              <path
                className="lp-icon"
                d={`M${cx - 4} 84 h7 a2.4 2.4 0 0 0 0 -5 a3.4 3.4 0 0 0 -6 0 a2.4 2.4 0 0 0 -1 5 z`}
              />
            )}
            <rect className={sky === "now" ? "lp-red" : "lp-ink"} x={cx - 5} y="90" width="10" height="3" rx="1" />
          </g>
        );
      })}

      <rect className="lp-card" x="22" y="102" width="118" height="30" rx="4" />
      {[0, 1, 2, 3, 4, 5].map((n) => {
        const x = 26 + (n % 3) * 37;
        const y = 106 + Math.floor(n / 3) * 12;
        const storm = n === 5;

        return (
          <g key={n}>
            <rect className={storm ? "lp-red-soft" : "lp-chip"} x={x} y={y} width="34" height="10" rx="2.5" />
            {storm ? (
              <path className="lp-bolt" d={`M${x + 5} ${y + 2} l-2 3.4 h1.8 l-0.8 2.6 l3 -4 h-1.8 l0.8 -2 z`} />
            ) : (
              <circle className="lp-sun" cx={x + 5} cy={y + 5} r="2.2" />
            )}
            <rect className="lp-ink" x={x + 10} y={y + 3} width="18" height="2.4" rx="1" />
          </g>
        );
      })}
      <rect className="lp-card" x="144" y="102" width="74" height="30" rx="4" />
      <rect className="lp-ink" x="149" y="108" width="12" height="3" rx="1" />
      <rect className="lp-dim" x="166" y="108" width="46" height="3" rx="1" />
      <rect className="lp-ink" x="149" y="118" width="12" height="3" rx="1" />
      <rect className="lp-dim" x="166" y="118" width="38" height="3" rx="1" />

      <rect className="lp-card" x="226" y="8" width="88" height="124" rx="5" />
      <rect className="lp-dim" x="232" y="14" width="30" height="2.5" rx="1" />
      <rect className="lp-red-soft" x="230" y="21" width="80" height="14" rx="3" />
      <circle className="lp-red" cx="237" cy="28" r="3.4" />
      <rect className="lp-ink" x="244" y="25" width="34" height="3" rx="1" />
      <rect className="lp-dim" x="244" y="30" width="24" height="2" rx="1" />
      <rect className="lp-ink" x="292" y="25" width="14" height="3" rx="1" />
      <path className="lp-red-line" d="M242 38 V66" />
      {[40, 49, 58].map((y) => (
        <g key={y}>
          <rect className="lp-ink" x="246" y={y + 1} width="30" height="2.4" rx="1" />
          <rect className={y === 40 ? "lp-pill-solid" : "lp-pill"} x="284" y={y - 1} width="24" height="7" rx="3.5" />
        </g>
      ))}
      <circle className="lp-amber" cx="237" cy="76" r="3.4" />
      <rect className="lp-ink" x="244" y="73" width="30" height="3" rx="1" />
      <rect className="lp-dim" x="244" y="78" width="22" height="2" rx="1" />
      <rect className="lp-ink" x="294" y="73" width="12" height="3" rx="1" />
    </>
  );
}

/** One building's look: calm, glowing with a warning, or on fire with a critical alert. */
type Tone = "calm" | "glow" | "fire";

/** Props for {@link Building}. */
interface BuildingProps {
  /** Where the middle of its base sits on the picture. */
  x: number;
  y: number;
  /** Half the width of its base. */
  size: number;
  /** How tall it stands. */
  height: number;
  /** Its state. */
  tone?: Tone;
}

/**
 * One building of the city in miniature: an iso box, its roof lighter than its walls, with lit windows in rows on both
 * walls, as City draws a system.
 *
 * @param props - Where it stands, its size, and its state.
 */
function Building({ x, y, size, height, tone = "calm" }: BuildingProps) {
  const half = size / 2;
  const left = { x: x - size, y };
  const bottom = { x, y: y + half };
  const right = { x: x + size, y };
  const rows = Math.max(1, Math.floor((height - 3) / 4.5));
  const windows: { x: number; y: number }[] = [];

  for (let row = 0; row < rows; row++) {
    for (const t of [0.33, 0.66]) {
      const lift = height - 4 - row * 4.5;

      windows.push({ x: left.x + (bottom.x - left.x) * t, y: left.y + (bottom.y - left.y) * t - lift });
      windows.push({ x: bottom.x + (right.x - bottom.x) * t, y: bottom.y + (right.y - bottom.y) * t - lift });
    }
  }

  return (
    <g className={`lp-building ${tone}`}>
      <path
        className="lp-wall-left"
        d={`M${left.x} ${left.y} L${bottom.x} ${bottom.y} V${bottom.y - height} L${left.x} ${left.y - height} Z`}
      />
      <path
        className="lp-wall-right"
        d={`M${bottom.x} ${bottom.y} L${right.x} ${right.y} V${right.y - height} L${bottom.x} ${bottom.y - height} Z`}
      />
      <path
        className="lp-roof"
        d={`M${x} ${y - half - height} L${right.x} ${right.y - height} L${x} ${y + half - height} L${left.x} ${left.y - height} Z`}
      />
      {windows.map((spot, n) => (
        <rect key={n} className="lp-window" x={spot.x - 0.7} y={spot.y - 1} width="1.4" height="2" />
      ))}
    </g>
  );
}

/**
 * City: its top bar with the menu, the counts of what burns and glows, two districts of buildings with the calls along
 * the street between them, and the panel of what needs you.
 */
function CityScene({ id }: SceneProps) {
  const shop: BuildingProps[] = [
    { x: 100, y: 66, size: 8, height: 30 },
    { x: 84, y: 74, size: 8, height: 30, tone: "fire" },
    { x: 116, y: 74, size: 8, height: 18, tone: "glow" },
    { x: 100, y: 82, size: 8, height: 26 },
    { x: 132, y: 82, size: 8, height: 24 },
    { x: 68, y: 82, size: 7, height: 12 },
    { x: 116, y: 90, size: 8, height: 30 },
    { x: 84, y: 90, size: 7, height: 14 },
  ];
  const billing: BuildingProps[] = [
    { x: 198, y: 100, size: 7, height: 16 },
    { x: 212, y: 107, size: 7, height: 14, tone: "glow" },
  ];

  return (
    <>
      <defs>
        <radialGradient id={`${id}-fire`}>
          <stop offset="0" className="lp-stop-fire" />
          <stop offset="1" className="lp-stop-fire fade" />
        </radialGradient>
        <radialGradient id={`${id}-glow`}>
          <stop offset="0" className="lp-stop-amber" />
          <stop offset="1" className="lp-stop-amber fade" />
        </radialGradient>
      </defs>
      <rect className="lp-bg" width="320" height="132" />

      <rect className="lp-bar" width="320" height="16" />
      <path className="lp-brand" d="M6 7 l2.5 2.5 l3 -4 l3 5 l2 -2" />
      <rect className="lp-ink" x="20" y="6" width="16" height="4" rx="1.5" />
      <rect className="lp-selected" x="42" y="3" width="20" height="10" rx="2.5" />
      <rect className="lp-ink" x="46" y="7" width="12" height="2.5" rx="1" />
      <rect className="lp-accent" x="44" y="15" width="16" height="1.4" rx="0.7" />
      {[68, 90, 112, 150].map((x, n) => (
        <g key={x}>
          <rect className="lp-dim" x={x} y="7" width="16" height="2.5" rx="1" />
          {n === 2 && <circle className="lp-red" cx={x + 20} cy="8.2" r="2.4" />}
          {n === 2 && <circle className="lp-amber" cx={x + 25} cy="8.2" r="2.4" />}
        </g>
      ))}
      <rect className="lp-chip" x="182" y="3" width="34" height="10" rx="3" />
      <rect className="lp-chip" x="220" y="3" width="44" height="10" rx="3" />
      <rect className="lp-chip" x="268" y="3" width="22" height="10" rx="3" />
      <circle className="lp-accent" cx="306" cy="8" r="5" />

      <rect className="lp-red" x="8" y="22" width="5" height="7" rx="1" />
      <rect className="lp-dim" x="15" y="25" width="14" height="3" rx="1" />
      <rect className="lp-amber" x="33" y="22" width="5" height="7" rx="1" />
      <rect className="lp-dim" x="40" y="25" width="18" height="3" rx="1" />
      <rect className="lp-ink" x="62" y="22" width="9" height="7" rx="1" />
      <rect className="lp-dim" x="73" y="25" width="12" height="3" rx="1" />

      <g transform="translate(-14 -3) scale(1.12)">
        <path className="lp-plate" d="M100 50 L156 78 L100 106 L44 78 Z" />
        <path className="lp-plate" d="M205 86 L235 101 L205 116 L175 101 Z" />
        <path className="lp-street" d="M134 96 L164 110 L184 104" />
        <rect className="lp-street-chip" x="140" y="98" width="18" height="6" rx="1.5" />
        <path className="lp-ink" d="M122 46 l3 -5 l3 5 z" />

        <ellipse fill={`url(#${id}-fire)`} cx="84" cy="62" rx="24" ry="22" />
        <ellipse fill={`url(#${id}-glow)`} cx="212" cy="100" rx="16" ry="12" />
        {shop.map((building) => (
          <Building key={`${building.x}-${building.y}`} {...building} />
        ))}
        {billing.map((building) => (
          <Building key={`${building.x}-${building.y}`} {...building} />
        ))}
        <path className="lp-pin-line" d="M212 72 V84" />
        <circle className="lp-amber" cx="212" cy="70" r="4.2" />
      </g>

      <rect className="lp-panel" x="256" y="22" width="58" height="50" rx="4" />
      <rect className="lp-dim" x="261" y="27" width="22" height="2" rx="1" />
      <rect className="lp-red-soft" x="259" y="33" width="52" height="16" rx="3" />
      <circle className="lp-red" cx="265" cy="39" r="3" />
      <rect className="lp-ink" x="271" y="36" width="24" height="2.5" rx="1" />
      <rect className="lp-dim" x="271" y="41" width="18" height="2" rx="1" />
      <circle className="lp-amber" cx="265" cy="59" r="3" />
      <rect className="lp-ink" x="271" y="56" width="22" height="2.5" rx="1" />
      <rect className="lp-dim" x="271" y="61" width="16" height="2" rx="1" />

      <rect className="lp-panel" x="256" y="78" width="58" height="50" rx="4" />
      <rect className="lp-dim" x="261" y="83" width="26" height="2" rx="1" />
      {[0, 1, 2].map((n) => {
        const y = 92 + n * 12;

        return (
          <g key={n}>
            <rect className="lp-ink" x="261" y={y} width="14" height="2.5" rx="1" />
            {n === 0 && <rect className="lp-red" x="279" y={y} width="9" height="2" />}
            {n < 2 && <rect className="lp-amber" x={n === 0 ? 288 : 279} y={y} width="6" height="2" />}
            <rect
              className="lp-gauge-green"
              x={n === 0 ? 294 : n === 1 ? 285 : 279}
              y={y}
              width={n === 0 ? 15 : n === 1 ? 24 : 30}
              height="2"
            />
          </g>
        );
      })}
    </>
  );
}
