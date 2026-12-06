/**
 * Where a chart's moment or bar leads (ADR 0058): an address narrowed to the slice the mark stands for, as a window of
 * its own in `from` and `to`. The preset and any moment looked around (`around`) go, as the shell's own narrowing does
 * (VEY-180). On the same screen the address's view stays, as the query, so the slice is read the way the chart was; on
 * another screen only the target's own parameters go along.
 *
 * @param target - The screen's path, with its own query parameters if it has them.
 * @param window - The slice, as ISO instants.
 * @param current - The address's parameters now, for a slice of the same screen; left out for another screen.
 * @returns The address.
 */
export function sliceHref(target: string, window: { from: string; to: string }, current?: URLSearchParams): string {
  const mark = target.indexOf("?");
  const path = mark < 0 ? target : target.slice(0, mark);
  const params = new URLSearchParams(current);

  for (const [key, value] of new URLSearchParams(mark < 0 ? "" : target.slice(mark + 1))) {
    params.set(key, value);
  }

  for (const key of ["range", "from", "to", "around"]) {
    params.delete(key);
  }

  params.set("from", window.from);
  params.set("to", window.to);

  return `${path}?${params.toString()}`;
}
