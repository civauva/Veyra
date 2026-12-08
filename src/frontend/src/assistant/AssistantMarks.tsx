import { useMemo } from "react";

import { useViewMode } from "../ui/ViewToggle";
import { shown } from "./entry";
import { useAssistant } from "./assistantStore";

/**
 * The element on the page that marks a part.
 *
 * @param id - The part's ID.
 * @returns The element, or null when the page has none.
 */
export function partElement(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-assistant-part="${CSS.escape(id)}"]`);
}

/**
 * Whether a part is on the page and drawn: a part the board leaves out, such as a tile a person removed, is not in
 * the page, and an empty panel hidden by its setting (ADR 0054) is in the page but not drawn. A browser without the
 * check counts every part in the page as drawn.
 *
 * @param id - The part's ID.
 * @returns True when the part can be shown.
 */
export function onPage(id: string): boolean {
  const element = partElement(id);

  return element !== null && (typeof element.checkVisibility !== "function" || element.checkVisibility());
}

/**
 * The first of the parts, from an index on, that is on the page and drawn, so the walk-through never stops at a part
 * that cannot show.
 *
 * @param parts - The parts the view shows, in reading order.
 * @param from - The index to start from.
 * @returns The part, or undefined when none is left.
 */
export function nextOnPage<P extends { id: string }>(parts: P[], from: number): P | undefined {
  return parts.slice(from).find((part) => onPage(part.id));
}

/**
 * The last of the parts, from an index back, that is on the page and drawn.
 *
 * @param parts - The parts the view shows, in reading order.
 * @param from - The index to start from, going back.
 * @returns The part, or undefined when none is before it.
 */
export function previousOnPage<P extends { id: string }>(parts: P[], from: number): P | undefined {
  return parts
    .slice(0, from + 1)
    .reverse()
    .find((part) => onPage(part.id));
}

/** Props for {@link FigureTag}. */
export interface FigureTagProps {
  /** The figure's ID in the page's entry. */
  figure: string;
}

/**
 * A figure's tag, its part's number and a letter in a rounded box (ADR 0070), beside its label while the panel points
 * at the figure.
 *
 * @param props - The figure.
 */
export function FigureTag({ figure }: FigureTagProps) {
  const { lit, page } = useAssistant();
  const [mode] = useViewMode();
  const entry = page?.entry ?? null;
  const tags = useMemo(() => (entry ? shown(entry, mode === "advanced").tags : {}), [entry, mode]);
  const tag = tags[figure];

  if (!tag || lit !== figure) {
    return null;
  }

  return (
    <span className="as-tag lit" aria-hidden="true">
      {tag}
    </span>
  );
}
