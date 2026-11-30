/**
 * The words the server puts in place of a value a person's teams hide (ADR 0047): SQL statement text, a log message
 * body, or a request detail. The server replaces the value before the answer leaves Veyra, so the app never holds the
 * real one; it only recognises these words to draw them as hidden rather than as data.
 */
export const hiddenMarker = "hidden for your teams";

/**
 * Whether a value is one the person's teams hide (ADR 0047).
 *
 * @param value - A value from the server, such as a log body or a statement's text.
 * @returns True when the server put {@link hiddenMarker} in its place.
 */
export function isHidden(value: string | null | undefined): boolean {
  return value === hiddenMarker;
}

/**
 * Why a figure counted for the whole installation is missing (ADR 0047): the storage figures, the live ingest rates,
 * and the Overview's ingestion chart cannot be split by block, so the server leaves them out for a person whose teams
 * see only part of Veyra.
 */
export const partOfVeyraWords = "Your teams see part of Veyra, so installation-wide figures are left out.";

/** Why a log search box takes no words for a person whose teams hide log message bodies (ADR 0047). */
export const bodySearchOffWords = "Your teams hide log message bodies, so searching their text is off.";

/** Why there is no attribute filter for a person whose teams hide request details (ADR 0047). */
export const detailFiltersOffWords = "Your teams hide request details, so filtering by them is off.";
