import { useMemo } from "react";

import { useViewMode } from "../ui/ViewToggle";
import { shown, type Shown } from "./entry";
import { assistantActions, useAssistant } from "./assistantStore";

/** What the page shows now, from the open page's entry and the view; null for a page without one. */
function useShown(): Shown | null {
  const { page } = useAssistant();
  const [mode] = useViewMode();
  const entry = page?.entry ?? null;

  return useMemo(() => (entry ? shown(entry, mode === "advanced") : null), [entry, mode]);
}

/**
 * The first of the parts, from an index on, whose mark is on the page and shown: a part the board leaves out, such as
 * a tile a person removed or an empty panel hidden, is skipped, so the walk-through never stops at a note that cannot show.
 *
 * @param parts - The parts the view shows, in reading order.
 * @param from - The index to start from.
 * @returns The part, or undefined when none is left.
 */
export function nextOnPage<P extends { id: string }>(parts: P[], from: number): P | undefined {
  return parts.slice(from).find((part) => {
    const mark = document.querySelector(`[data-assistant-mark="${CSS.escape(part.id)}"]`);

    // In the page and drawn: an empty panel hidden by its setting (ADR 0054) is in the page but not shown. A
    // browser without the check counts every mark in the page as shown.
    return mark !== null && (typeof mark.checkVisibility !== "function" || mark.checkVisibility());
  });
}

/** Props for {@link AssistantMark}. */
export interface AssistantMarkProps {
  /** The part's ID in the page's entry. */
  part: string;
}

/**
 * A part's number, a circle in the flow of its heading (ADR 0070), shown while the Assistant shows the numbers. It
 * opens the part's note: what the part says now, and the next part.
 *
 * @param props - The part.
 */
export function AssistantMark({ part }: AssistantMarkProps) {
  const { marks, tip, page, limits } = useAssistant();
  const view = useShown();

  if (!marks || !view || !page) {
    return null;
  }

  const index = view.parts.findIndex((one) => one.id === part);
  const spec = view.parts[index];

  if (!spec) {
    return null;
  }
  const open = tip === part;
  const next = open ? nextOnPage(view.parts, index + 1) : undefined;
  const now = page.data === null ? undefined : page.entry.read(page.data, limits).parts[part];

  return (
    <span className="as-mark-wrap" data-assistant-mark={part}>
      <button
        type="button"
        className={open ? "as-mark open" : "as-mark"}
        aria-label={`What part ${index + 1} says: ${spec.title}`}
        aria-expanded={open}
        onClick={() => assistantActions.setTip(open ? null : part)}
      >
        {index + 1}
      </button>
      {open && (
        <span className="as-note" role="note" data-assistant-note>
          <span className="as-note-count">
            {index + 1} of {view.parts.length}
          </span>
          <b>{spec.title}</b>
          <span>{now ?? spec.says}</span>
          <span className="as-note-actions">
            <button
              type="button"
              className="as-button primary"
              onClick={() => (next ? assistantActions.setTip(next.id) : assistantActions.setMarks(false))}
            >
              {next ? "Next ›" : "Done"}
            </button>
          </span>
        </span>
      )}
    </span>
  );
}

/**
 * A heading for a part that has none of its own, such as a row of figures: its number and title, shown only while the
 * Assistant shows the numbers.
 *
 * @param props - The part.
 */
export function AssistantPartHead({ part }: AssistantMarkProps) {
  const { marks } = useAssistant();
  const view = useShown();
  const spec = view?.parts.find((one) => one.id === part);

  if (!marks || !spec) {
    return null;
  }

  return (
    <div className="as-part-head">
      <AssistantMark part={part} />
      <b>{spec.title}</b>
    </div>
  );
}

/** Props for {@link FigureTag}. */
export interface FigureTagProps {
  /** The figure's ID in the page's entry. */
  figure: string;
}

/**
 * A figure's tag, its part's number and a letter in a rounded box (ADR 0070), beside its label: shown with the
 * numbers, or while the panel points at the figure.
 *
 * @param props - The figure.
 */
export function FigureTag({ figure }: FigureTagProps) {
  const { marks, lit } = useAssistant();
  const view = useShown();
  const tag = view?.tags[figure];

  if (!tag || !(marks || lit === figure)) {
    return null;
  }

  return (
    <span className={lit === figure ? "as-tag lit" : "as-tag"} aria-hidden="true">
      {tag}
    </span>
  );
}
