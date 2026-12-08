/**
 * The pictures of a thing's facts and actions in its header (VEY-192): thin strokes on a 24 grid, drawn as Console
 * draws its own, so every look shows a thing's facts alike.
 */
const paths = {
  database:
    "M4 5.5c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13" +
    "M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  monitor: "M3 4h18v12H3zM8 20h8M12 16v4",
  cpu: "M7 7h10v10H7zM10 10h4v4h-4zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 7v5l3 2",
  layers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5",
  archive: "M3 4h18v5H3zM5 9v11h14V9M10 13h4",
  code: "M8 7l-5 5 5 5M16 7l5 5-5 5",
  globe: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18",
  box: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  server: "M3 4h18v7H3zM3 13h18v7H3zM7 7.5h.01M7 16.5h.01",
  tag: "M3 12V4h8l10 10-8 8zM7.5 7.5h.01",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  lock: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4M12 15v2",
  play: "M7 4l13 8-13 8z",
  calendar: "M3 5h18v16H3zM3 10h18M8 3v4M16 3v4",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  logs: "M4 6h16M4 10h16M4 14h10M4 18h7",
  traces: "M4 5h7M8 10h9M12 15h8M6 20h5M4 5v15",
  settings:
    "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17" +
    "M17 7l2.1-2.1",
  pause: "M8 5v14M16 5v14",
  check: "M5 12.5l4.5 4.5L19 7.5",
  edit: "M4 20h4L20 8l-4-4L4 16z",
  close: "M6 6l12 12M18 6L6 18",
  jobs: "M3 6h8M3 12h5M3 18h8M13.5 12a4.5 4.5 0 1 0 9 0 4.5 4.5 0 0 0-9 0zM18 9.5V12l1.6 1.2M14 4.5l2 1.5-2 1.5",
} as const;

/** A fact's or an action's picture. */
export type FactIconName = keyof typeof paths;

/** Props for {@link FactIcon}. */
interface FactIconProps {
  /** Which picture. */
  name: FactIconName;
  /** Its width and height in pixels. */
  size?: number;
}

/** One picture beside a fact or in an action. Decorative: the words beside it say what it is. */
export function FactIcon({ name, size = 15 }: FactIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
