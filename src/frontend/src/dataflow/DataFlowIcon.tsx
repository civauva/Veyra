import type { ReactNode } from "react";

/** The small line pictures of the data flow, on a 16 by 16 grid, as the approved mockup draws them. */
const icons = {
  sdk: (
    <>
      <polygon points="8,1.5 14,5 14,11 8,14.5 2,11 2,5" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
  collector: <path d="M2.5 3h11L9.2 8.2V13l-2.4-1.2V8.2z" />,
  agent: (
    <>
      <path d="M8 1.5l6.5 6.5L8 14.5 1.5 8z" />
      <circle cx="8" cy="8" r="1.8" />
    </>
  ),
  browser: (
    <>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.6" />
      <path d="M1.5 5.8h13" />
    </>
  ),
  receiver: (
    <>
      <path d="M9.5 2.5h3a1.2 1.2 0 0 1 1.2 1.2v8.6a1.2 1.2 0 0 1-1.2 1.2h-3" />
      <path d="M2 8h8M7 5l3 3-3 3" />
    </>
  ),
  key: (
    <>
      <circle cx="5" cy="8" r="2.6" />
      <path d="M7.6 8H14M11.5 8v2.4M13.6 8v1.8" />
    </>
  ),
  logs: <path d="M3 3.5h10M3 6.5h10M3 9.5h10M3 12.5h6" />,
  metrics: <path d="M2 13.5h12M2.5 11l3.5-4.5 3 2.5 4.5-6" />,
  traces: (
    <>
      <rect x="2" y="2.6" width="8" height="2.6" rx="1" />
      <rect x="5" y="6.7" width="7.5" height="2.6" rx="1" />
      <rect x="7" y="10.8" width="7" height="2.6" rx="1" />
    </>
  ),
  writers: <path d="M2.5 4h7M2.5 8h9M2.5 12h7M11.5 5.5L14 8l-2.5 2.5" />,
  database: (
    <>
      <ellipse cx="8" cy="3.6" rx="5.5" ry="2" />
      <path d="M2.5 3.6v8.8c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2V3.6" />
      <path d="M2.5 8c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2" />
    </>
  ),
  clock: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.8V8l2.2 1.3" />
    </>
  ),
  screen: (
    <>
      <rect x="1.8" y="2.5" width="12.4" height="8.5" rx="1.2" />
      <path d="M6 14h4M8 11v3" />
    </>
  ),
  bell: (
    <>
      <path d="M4 11V7.5a4 4 0 0 1 8 0V11l1.2 1.5H2.8z" />
      <path d="M6.6 14a1.5 1.5 0 0 0 2.8 0" />
    </>
  ),
  incident: (
    <>
      <path d="M8 2l6.5 11.5h-13z" />
      <path d="M8 6.5v3.2M8 11.6v.2" />
    </>
  ),
  mail: (
    <>
      <rect x="1.8" y="3.2" width="12.4" height="9.6" rx="1.4" />
      <path d="M2.2 4l5.8 4.6L13.8 4" />
    </>
  ),
  pause: <path d="M5.5 3.5v9M10.5 3.5v9" />,
  play: <path d="M5 3.2v9.6L12.5 8z" />,
} satisfies Record<string, ReactNode>;

/** The name of one of the data flow's pictures. */
export type DataFlowIconName = keyof typeof icons;

/** Props for {@link DataFlowIcon}. */
export interface DataFlowIconProps {
  /** Which picture. */
  name: DataFlowIconName;
  /** Its width and height in pixels; 16 by default. */
  size?: number;
  /** A class for its colour or place. */
  className?: string;
}

/**
 * One of the data flow's pictures, drawn in the current text colour. It is decoration: the words beside it say what
 * it shows.
 *
 * @param props - The picture, its size, and its class.
 * @returns The picture.
 */
export function DataFlowIcon({ name, size = 16, className }: DataFlowIconProps) {
  return (
    <svg
      className={className ? `df-icon ${className}` : "df-icon"}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {icons[name]}
    </svg>
  );
}
