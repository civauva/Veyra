import type { AlertSeverity } from "../api/types";
import { levelTone } from "./alertLevels";
import "./levelMark.css";

/** The level's picture, drawn on a 24-unit grid with the text's colour: an octagon, a triangle, a light. */
const pictures: Record<AlertSeverity, string> = {
  Critical: "M8.5 3h7L21 8.5v7L15.5 21h-7L3 15.5v-7zM12 8v5M12 16.5v.01",
  Warning: "M12 3.5 21.5 20h-19zM12 10v4.5M12 17.5v.01",
  Advice:
    "M9 17h6M10 20.5h4M12 3.5a5.5 5.5 0 0 0-3.2 10c.7.5 1.2 1.3 1.2 2.2V17h4v-1.3c0-.9.5-1.7 1.2-2.2A5.5 5.5 0 0 0 12 3.5z",
};

/** Props for {@link LevelMark}. */
export interface LevelMarkProps {
  /** The alert's level, which gives the mark its tone and picture. */
  level: AlertSeverity;
  /**
   * The alert's number, where the list is numbered as the bell counts; the mark holds it in place of the picture. An
   * alert the bell has not numbered yet shows the picture.
   */
  n?: number | null;
}

/**
 * An alert's level at the start of its row (VEY-218): a small square tinted in the level's tone, red for critical,
 * amber for warning, and blue for advice, holding the level's picture or the alert's number. It is one look for every
 * list of open alerts. A picture's row says the level in words, so that mark is hidden from screen readers; a numbered
 * mark says its level to them, as its colour alone would not.
 *
 * @param props - The level, and the number where the list has one.
 */
export function LevelMark({ level, n }: LevelMarkProps) {
  return (
    <span className={`level-mark ${levelTone(level)}`} aria-hidden={n === undefined || n === null ? "true" : undefined}>
      {n === undefined || n === null ? (
        <svg viewBox="0 0 24 24" width="16" height="16">
          <path
            d={pictures[level]}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        <>
          <span aria-hidden="true">{n}</span>
          <span className="visually-hidden">{level}</span>
        </>
      )}
    </span>
  );
}
