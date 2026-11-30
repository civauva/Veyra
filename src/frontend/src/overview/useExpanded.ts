import { useCallback } from "react";
import { useSearchParams } from "react-router";

/** The tiles that expand over the whole Overview (ADR 0046). */
export type ExpandedTile = "topology" | "dataFlow";

/** The older addresses of the map and the flow, from when they were tabs, so links made then still open them. */
const fromTab: Record<string, ExpandedTile> = { topology: "topology", flow: "dataFlow" };

/**
 * The tile grown over the whole Overview, kept in the address as `expand=topology` or `expand=dataFlow`, so the view
 * can be shared and the browser's Back returns to the board. Opening and closing keep the rest of the address, the
 * time range included. An address from the tabs' time, `tab=topology` or `tab=flow`, opens the same view.
 *
 * @returns The expanded tile or null, a function that expands one, and one that returns to the board.
 */
export function useExpanded(): [ExpandedTile | null, (tile: ExpandedTile) => void, () => void] {
  const [params, setParams] = useSearchParams();
  const asked = params.get("expand");
  const expanded: ExpandedTile | null =
    asked === "topology" || asked === "dataFlow" ? asked : (fromTab[params.get("tab") ?? ""] ?? null);

  const open = useCallback(
    (tile: ExpandedTile) =>
      setParams((now) => {
        const next = new URLSearchParams(now);
        next.delete("tab");
        next.set("expand", tile);

        return next;
      }),
    [setParams],
  );

  const close = useCallback(
    () =>
      setParams((now) => {
        const next = new URLSearchParams(now);
        next.delete("tab");
        next.delete("expand");

        return next;
      }),
    [setParams],
  );

  return [expanded, open, close];
}
