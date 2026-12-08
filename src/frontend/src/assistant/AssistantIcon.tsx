import type { PartIcon as PartIconName, Tone } from "./entry";

/** Props for {@link AssistantIcon}. */
export interface AssistantIconProps {
  /** Its width and height in pixels. */
  size?: number;
}

/**
 * The Assistant's picture: a compass, as the Assistant guides through the page (ADR 0071). The same in every look, so
 * the one icon reads the same everywhere.
 *
 * @param props - Its size.
 */
export function AssistantIcon({ size = 16 }: AssistantIconProps) {
  return (
    <svg className="as-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M16.2 7.8 13.4 13.4 7.8 16.2 10.6 10.6z" fill="currentColor" />
      <circle cx="12" cy="12" r="1.2" className="as-icon-pin" />
    </svg>
  );
}

/** Props for {@link ToneIcon}. */
export interface ToneIconProps {
  /** How the verdict stands. */
  tone: Tone;
}

/**
 * The verdict's picture: a check when it is fine, an exclamation when it needs care or action, a dot when not judged.
 *
 * @param props - The tone.
 */
export function ToneIcon({ tone }: ToneIconProps) {
  return (
    <svg className="as-tone" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="9" />
      {tone === "ok" ? (
        <path d="M6 10.5 8.8 13 14 7.5" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      ) : tone === "none" ? null : (
        <>
          <rect x="9" y="5" width="2" height="6" rx="1" />
          <circle cx="10" cy="14" r="1.2" />
        </>
      )}
    </svg>
  );
}

/** Each part picture's lines, drawn on a 24-pixel square with a 1.8-pixel stroke. */
const partPaths: Record<PartIconName, string> = {
  state: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM8.5 12.2l2.4 2.3 4.6-5",
  figures: "M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z",
  chart: "M4 19h16M5 15l4-5 3.5 3L19 6",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  table: "M4 5h16v14H4zM4 10h16M4 15h16M10 5v14",
  map: "M6.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM17.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM12 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM8 8.5l3 7M16 8.5l-3 7M9 6.5h6",
  filter: "M4 5h16l-6 7.5V19l-4-2v-4.5z",
  search: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20",
  time: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 7.5V12l3 2",
  alert: "M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 1.5H5zM10 20.5h4",
  settings: "M5 7h9M18 7h1M5 17h1M10 17h9M16 5v4M8 15v4",
  people:
    "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3.5 19a5.5 5.5 0 0 1 11 0M16 11a2.5 2.5 0 1 0 0-5M17 14a4.5 4.5 0 0 1 3.5 5",
  key: "M11.6 12H20M17 12v3M20 12v2.5M8 15.6a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2z",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  text: "M5 6h14M5 10h14M5 14h14M5 18h9",
  action: "M8 5.5v13l10-6.5z",
  heat: "M4 4h5v5H4zM10 4h5v5h-5zM16 4h4v5h-4zM4 10h5v5H4zM10 10h5v5h-5zM16 10h4v5h-4zM4 16h5v4H4zM10 16h5v4h-5zM16 16h4v4h-4z",
};

/** Props for {@link PartIcon}. */
export interface PartIconProps {
  /** Which picture, by what the part is. */
  name: PartIconName;
}

/**
 * A part's picture in the panel's list: a line drawing in the part's colour, standing for what the part is.
 *
 * @param props - The picture.
 */
export function PartIcon({ name }: PartIconProps) {
  return (
    <svg className="as-part-icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d={partPaths[name]}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
