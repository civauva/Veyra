import type { Tone } from "./entry";

/** Props for {@link AssistantIcon}. */
export interface AssistantIconProps {
  /** Its width and height in pixels. */
  size?: number;
}

/**
 * The Assistant's picture: a four-pointed spark, the same in every look, so the one icon reads the same everywhere.
 *
 * @param props - Its size.
 */
export function AssistantIcon({ size = 16 }: AssistantIconProps) {
  return (
    <svg className="as-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2.5 13.9 9 20.5 11.9 13.9 14.8 12 21.5 10.1 14.8 3.5 11.9 10.1 9z" fill="currentColor" />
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
