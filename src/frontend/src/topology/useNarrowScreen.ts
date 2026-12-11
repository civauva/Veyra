import { useEffect, useState } from "react";

/** The widths of a phone's screen. */
const narrowQuery = "(max-width: 719px)";

/**
 * Whether the screen is a phone's, where a map is read only (VEY-125): drawing on it needs room. Without
 * `matchMedia`, as in tests, the screen counts as wide.
 *
 * @returns True on a phone.
 */
export function useNarrowScreen(): boolean {
  const [narrow, setNarrow] = useState(
    () => typeof window.matchMedia === "function" && window.matchMedia(narrowQuery).matches,
  );

  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      return undefined;
    }

    const list = window.matchMedia(narrowQuery);
    const onChange = () => setNarrow(list.matches);
    list.addEventListener("change", onChange);

    return () => list.removeEventListener("change", onChange);
  }, []);

  return narrow;
}
