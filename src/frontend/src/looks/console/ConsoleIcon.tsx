/** The pictures the Console look draws, as in the VEY-69 mockups: thin strokes on a 24 grid. */
const paths = {
  overview: "M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z",
  city: "M3 21h18M5 21V10h5v11M10 21V4h6v17M16 21v-8h4v8M12.5 8h1M12.5 12h1M7 14h1",
  logs: "M4 6h16M4 10h16M4 14h10M4 18h7",
  traces: "M4 5h7M8 10h9M12 15h8M6 20h5M4 5v15",
  metrics: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  incidents: "M12 4 21.5 20h-19zM12 10v4.5M12 17.5h.01",
  issues:
    "M8.5 10a3.5 3.5 0 0 1 7 0v5a3.5 3.5 0 0 1-7 0zM10 6.5 9 5M14 6.5 15 5" +
    "M8.5 12H5M19 12h-3.5M8.5 16H5.5M18.5 16h-3M12 10v8",
  alerts: "M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 21h4",
  bulb: "M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z",
  integrations: "M9 2.5v5M15 2.5v5M5.5 7.5h13v4a6.5 6.5 0 0 1-13 0zM12 18v3.5",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
  keys: "M11 12l9-9M17 6l3 3M15 8l2 2M12 15a4 4 0 1 1-8 0 4 4 0 0 1 8 0z",
  users:
    "M12.5 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0zM2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7" +
    "M18 14.8c1.8.8 3 2.6 3.5 5.2",
  notifications: "M4 6h16v10H8l-4 4z",
  settings:
    "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17" +
    "M17 7l2.1-2.1",
  layers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5",
  search: "M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0zM20 20l-3.5-3.5",
  chevron: "M6 9l6 6 6-6",
  menu: "M4 7h16M4 12h16M4 17h16",
  close: "M6 6l12 12M18 6L6 18",
  check: "M5 12.5l4.5 4.5L19 7.5",
  calendar: "M3 5h18v16H3zM3 10h18M8 3v4M16 3v4",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  play: "M7 4l13 8-13 8z",
  help: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h.01",
  hosts: "M3 4h18v7H3zM3 13h18v7H3zM7 7.5h.01M7 16.5h.01",
  container: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  database:
    "M4 5.5c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13" +
    "M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  services: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  jobs: "M3 6h8M3 12h5M3 18h8M13.5 12a4.5 4.5 0 1 0 9 0 4.5 4.5 0 0 0-9 0zM18 9.5V12l1.6 1.2M14 4.5l2 1.5-2 1.5",
  book: "M4 4h6a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4zM20 4h-6a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h7z",
  keyboard: "M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10",
  // The pictures of the figure tiles and the server's facts (VEY-88).
  cpu: "M7 7h10v10H7zM10 10h4v4h-4zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4",
  memory: "M2 7h20v9H2zM6 10v3M10 10v3M14 10v3M18 10v3M5 16v3M19 16v3",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 7v5l3 2",
  monitor: "M3 4h18v12H3zM8 20h8M12 16v4",
  activity: "M3 12h4l3-8 4 16 3-8h4",
  lock: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4M12 15v2",
  disk: "M3 13l3-8h12l3 8v6H3zM3 13h18M17 16h.01",
  archive: "M3 4h18v5H3zM5 9v11h14V9M10 13h4",
  growth: "M3 17l6-6 4 4 8-8M15 7h6v6",
  forward: "M9 6l6 6-6 6",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  code: "M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14",
  route:
    "M6 21a2 2 0 1 1 0-4 2 2 0 0 1 0 4zM18 7a2 2 0 1 1 0-4 2 2 0 0 1 0 4zM8 19h7.5a3.5 3.5 0 0 0 0-7h-7a3.5 3.5 0 0 1 0-7H16",
  tag: "M3 12V3h9l9 9-9 9zM7.5 7.5h.01",
  tool: "M7 10h3V7L6.5 3.5a6 6 0 0 1 8 8l6 6a2 2 0 0 1-3 3l-6-6a6 6 0 0 1-8-8z",
  repeat: "M4 11V9a3 3 0 0 1 3-3h12l-3-3M20 13v2a3 3 0 0 1-3 3H5l3 3",
} as const;

/** A picture's name. */
export type ConsoleIconName = keyof typeof paths;

/** Props for {@link ConsoleIcon}. */
interface ConsoleIconProps {
  /** Which picture. */
  name: ConsoleIconName;
  /** Its width and height in pixels. */
  size?: number;
  /** A class for placing it. */
  className?: string;
}

/** One Console picture. Decorative: the words beside it, or the control's label, say what it is. */
export function ConsoleIcon({ name, size = 16, className }: ConsoleIconProps) {
  return (
    <svg
      className={className}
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
