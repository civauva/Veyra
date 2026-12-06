/** The least room a label of the time axis takes, in pixels, so labels never touch. */
const tickRoom = 110;

/**
 * Which moments of a time axis carry a label: as many as the room allows, up to a most, spread evenly from the first
 * moment to the last, so the axis always says where it starts and ends.
 *
 * @param count - How many moments the axis has.
 * @param room - The axis's width in pixels.
 * @param most - The most labels it carries.
 * @returns The moments' indexes, first to last; none for fewer than two moments.
 */
export function tickIndexes(count: number, room: number, most: number): number[] {
  if (count < 2) {
    return [];
  }

  const wanted = Math.max(2, Math.min(most, Math.floor(room / tickRoom)));

  return Array.from({ length: wanted }, (_, index) => Math.round((index / (wanted - 1)) * (count - 1)));
}

/**
 * An SVG path through runs of points that breaks at each gap: a moment without data is null, so the line stops there
 * rather than joining across it. Each moment gives one point, as a line's, or several, as a heat map's step across its
 * column.
 *
 * @param moments - Each moment's points as `[x, y]`, or null for a gap.
 * @returns The path's `d`.
 */
export function gappedPath(moments: ([number, number][] | null)[]): string {
  let path = "";
  let drawing = false;

  for (const points of moments) {
    if (points === null) {
      drawing = false;

      continue;
    }

    for (const [x, y] of points) {
      path += `${drawing ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)} `;
      drawing = true;
    }
  }

  return path.trim();
}
