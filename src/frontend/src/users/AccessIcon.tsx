/** The pictures of the access screens (VEY-134): one per area, and the few the cards and chips need. */
export type AccessIconName =
  | "overview"
  | "logs"
  | "traces"
  | "metrics"
  | "databases"
  | "jobs"
  | "uptime"
  | "alerts"
  | "issues"
  | "topology"
  | "topology-maps"
  | "data-flow"
  | "integrations"
  | "settings"
  | "users"
  | "audit-trail"
  | "sql"
  | "body"
  | "tag"
  | "layers"
  | "target"
  | "shield"
  | "link"
  | "eye"
  | "pencil"
  | "lock"
  | "plus"
  | "trash"
  | "back"
  | "chevron"
  | "warn"
  | "info"
  | "person"
  | "people"
  | "system"
  | "host"
  | "service"
  | "check"
  | "close"
  | "save";

/** The outlines, on a 24-unit grid with a 1.7-unit stroke, as the sidebar's (VEY-26). */
const paths: Record<AccessIconName, string> = {
  overview: "M4 11l8-6.5 8 6.5V20h-5.5v-5h-5v5H4z",
  logs: "M5 6h14M5 10h14M5 14h10M5 18h7",
  traces: "M4 6h10M7 10h9M9 14h11M12 18h6",
  metrics: "M4 19h16M6 16l4-5 3.5 3L19 7",
  databases:
    "M5 6c0-1.4 3.1-2.5 7-2.5s7 1.1 7 2.5-3.1 2.5-7 2.5S5 7.4 5 6zM5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5",
  jobs: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2",
  uptime: "M3 12h4l3-7 4 14 3-7h4",
  alerts: "M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5zM10 20.5h4",
  issues:
    "M8.5 10a3.5 3.5 0 0 1 7 0v5a3.5 3.5 0 0 1-7 0zM10 6.5 9 5M14 6.5 15 5" +
    "M8.5 12H5M19 12h-3.5M8.5 16H5.5M18.5 16h-3M12 10v8",
  topology: "M4 4h6v6H4zM14 14h6v6h-6zM10 7h4a3 3 0 0 1 3 3v4M7 10v4a3 3 0 0 0 3 3h4",
  "topology-maps": "M4 5.5 9 3.5l6 2 5-2v15l-5 2-6-2-5 2zM9 3.5v15M15 5.5v15",
  "data-flow": "M5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM19 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6.5 15.5 17.5 8.5",
  integrations: "M9 3.5v4.5M15 3.5v4.5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0zM12 17v3.5",
  settings:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM10.3 3.5h3.4l.5 2.4 1.8 1 2.3-.8 1.7 2.9-1.8 1.6v2l1.8 1.6-1.7 2.9-2.3-.8-1.8 1-.5 2.4h-3.4l-.5-2.4-1.8-1-2.3.8-1.7-2.9 1.8-1.6v-2L4.1 9l1.7-2.9 2.3.8 1.8-1z",
  users:
    "M9 12.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM3.5 19a5.5 5.5 0 0 1 11 0M15.5 6.2a3 3 0 0 1 0 5.6M17 14.2a5 5 0 0 1 3.5 4.8",
  "audit-trail": "M12 3.5 19 6v5.5c0 4.2-3 7.6-7 9-4-1.4-7-4.8-7-9V6zM9 12l2 2 4-4",
  sql: "M8.5 8 4.5 12l4 4M15.5 8l4 4-4 4M13.5 6l-3 12",
  body: "M5.5 4.5h13v15h-13zM8.5 9h7M8.5 12.5h7M8.5 16h4",
  tag: "M4 4h7.5l8.5 8.5-7.5 7.5L4 11.5zM8.5 8.5h.01",
  layers: "M12 4 20.5 8.5 12 13 3.5 8.5zM3.5 12.5 12 17l8.5-4.5M3.5 16.5 12 21l8.5-4.5",
  target: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  shield: "M12 3.5 19 6v5.5c0 4.2-3 7.6-7 9-4-1.4-7-4.8-7-9V6zM9 12l2 2 4-4",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  eye: "M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  pencil: "M4.5 19.5 5.5 15 15.5 5a2 2 0 0 1 3 3l-10 10zM13.5 7l3 3",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  plus: "M12 5v14M5 12h14",
  trash: "M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5",
  back: "M14.5 5.5 8 12l6.5 6.5",
  chevron: "M9.5 5.5 16 12l-6.5 6.5",
  warn: "M12 4 21.5 20h-19zM12 10v4.5M12 17.5h.01",
  info: "M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 11v5.5M12 7.5h.01",
  person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20a7 7 0 0 1 14 0",
  people:
    "M9 12.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM3.5 19a5.5 5.5 0 0 1 11 0M15.5 6.2a3 3 0 0 1 0 5.6M17 14.2a5 5 0 0 1 3.5 4.8",
  system: "M4 4h16v16H4zM8 8h3v3H8zM13 13h3v3h-3zM11 9.5h3.5V13",
  host: "M4 5h16v6H4zM4 13h16v6H4zM7.5 8h.01M7.5 16h.01",
  service: "M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z",
  check: "M6 12.5l4 4 8-9",
  close: "M6.5 6.5l11 11M17.5 6.5l-11 11",
  save: "M5 4.5h11l3 3V19.5H5zM8 4.5v5h7v-5M8 19.5v-6h8v6",
};

/** Props for {@link AccessIcon}. */
interface AccessIconProps {
  /** Which picture. */
  name: AccessIconName;
  /** The width and height in pixels; 16 when left out. */
  size?: number;
  /** An extra class, for colour. */
  className?: string;
}

/** A picture of the access screens. Decorative: the words always sit beside it. */
export function AccessIcon({ name, size = 16, className }: AccessIconProps) {
  return (
    <svg
      className={className ? `acc-icon ${className}` : "acc-icon"}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
