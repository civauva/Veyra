import type { ResourceQuery } from "../api/types";
import { useKeptSimple, useViewMode } from "../ui/ViewToggle";
import type { ResourceFigure } from "./ResourceScreen";

/*
 * What a list shows in Simple (VEY-242): only what needs you, asked of the server, and a line saying how many more are
 * fine, with a way to see them all. Advanced lists everything. Inventory started it; the resource lists, Explore's
 * Metrics, and the Jobs list share it.
 */

/** The health a resource list asks for in Simple when the address chooses none: what needs you, silent ones included. */
export const needsYou = "critical,warning,silent";

/**
 * Whether a list keeps to what needs you: in Simple, while the address chooses nothing for the filter that decides it.
 * A choice in the address, such as a figure's link to the silent ones, is the person's and wins.
 *
 * @param params - The address's query.
 * @param name - The filter that decides what the list holds, such as `health`.
 * @returns True when the list should ask the server for only what needs you.
 */
export function useNeedsYou(params: URLSearchParams, name = "health"): boolean {
  const [mode] = useViewMode();

  return mode === "simple" && !params.get(name);
}

/**
 * A resource list's request, asking for only what needs you when the list keeps to it.
 *
 * @param request - The request the address makes.
 * @param needs - Whether the list keeps to what needs you, from {@link useNeedsYou}.
 * @returns The request, with the health of what needs you when it does.
 */
export function withNeedsYou<TRequest extends Pick<ResourceQuery, "filters">>(
  request: TRequest,
  needs: boolean,
): TRequest {
  return needs ? { ...request, filters: { ...request.filters, health: needsYou } } : request;
}

/** What {@link fineOf} needs of a list. */
export interface ListCount {
  /** How many items the server kept. */
  total: number;
  /** Whether an answer is on its way. */
  loading: boolean;
  /** Why the last read failed, or null. */
  error: string | null;
}

/**
 * How many more are fine: every one the counts hold, less those that need you. Left out while the list loads, when it
 * failed, and when the counts are not known or do not count what the list holds, as under a search.
 *
 * @param all - How many there are of what the list holds, from the server's counts; null when not known.
 * @param list - The list of what needs you.
 * @returns The number, or null when it is not known.
 */
export function fineOf(all: number | null, list: ListCount): number | null {
  return all === null || list.loading || list.error !== null ? null : Math.max(0, all - list.total);
}

/**
 * The figure that says how many need you and how many more are fine, for the head of a list in Simple.
 *
 * @param total - How many need you.
 * @param fine - How many more are fine; null when not known, as under a search.
 * @param help - What it counts, for its question mark.
 * @returns The figure.
 */
export function needYouFigure(total: number, fine: number | null, help: string): ResourceFigure {
  return {
    label: "Need you",
    value: total.toLocaleString("en"),
    detail: fine === null ? "critical, warning, or silent" : fineWords(fine),
    tone: total > 0 ? "warn" : undefined,
    help,
  };
}

/**
 * How many more are fine, in words.
 *
 * @param fine - The number.
 * @returns For example `3 more are fine`.
 */
export function fineWords(fine: number): string {
  return `${fine.toLocaleString("en")} more ${fine === 1 ? "is" : "are"} fine`;
}

/** Props for {@link FineLine}. */
export interface FineLineProps {
  /** How many more are fine; nothing is drawn when it is null. */
  fine: number | null;
  /** An extra class, for the look around it. */
  className?: string;
}

/**
 * The line under a list in Simple: how many more are fine, and a button that shows them all by switching to Advanced.
 * A person their teams keep to Simple (ADR 0047) gets the count without the button.
 */
export function FineLine({ fine, className }: FineLineProps) {
  const [, setMode] = useViewMode();
  const kept = useKeptSimple();

  if (fine === null) {
    return null;
  }

  return (
    <p className={className ? `needs-you-fine ${className}` : "needs-you-fine"}>
      {fineWords(fine)}
      {fine > 0 && !kept && (
        <>
          {" · "}
          <button type="button" className="link-button" onClick={() => setMode("advanced")}>
            Show them all
          </button>
        </>
      )}
    </p>
  );
}
