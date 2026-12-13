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

/**
 * A smooth SVG path through a run of points: a monotone cubic curve (Fritsch–Carlson), so the line flows through
 * every point without the corners of straight segments, and never swings above or below the values beside it, so a
 * flat stretch stays flat and no peak is invented.
 *
 * @param points - The run's points as `[x, y]`, in order across the plot (either way).
 * @param start - How the path begins: `M` to move there, `L` to carry on from a path already drawn.
 * @returns The path's `d`; a move alone for one point, empty for none.
 */
export function smoothPath(points: [number, number][], start: "M" | "L" = "M"): string {
  const first = points[0];

  if (!first) {
    return "";
  }

  const at = (value: number) => value.toFixed(1);
  let path = `${start}${at(first[0])} ${at(first[1])}`;

  if (points.length === 1) {
    return path;
  }

  const slopes = points.slice(1).map(([x, y], index) => {
    const [x0, y0] = points[index] as [number, number];

    return x === x0 ? 0 : (y - y0) / (x - x0);
  });
  const tangents = points.map((_, index) => {
    const before = slopes[index - 1];
    const after = slopes[index];

    if (before === undefined || after === undefined) {
      return before ?? after ?? 0;
    }

    // A turn keeps a level tangent there, so the curve never overshoots a peak or a dip.
    if (before * after <= 0) {
      return 0;
    }

    return (2 * before * after) / (before + after);
  });

  for (let index = 1; index < points.length; index += 1) {
    const [x0, y0] = points[index - 1] as [number, number];
    const [x1, y1] = points[index] as [number, number];
    const third = (x1 - x0) / 3;
    const t0 = tangents[index - 1] as number;
    const t1 = tangents[index] as number;

    path += ` C${at(x0 + third)} ${at(y0 + third * t0)} ${at(x1 - third)} ${at(y1 - third * t1)} ${at(x1)} ${at(y1)}`;
  }

  return path;
}

/** A group of neighbouring moments drawn as one point: where it sits, its mean, and its lowest and highest values. */
export interface Thinned {
  /** Its place across the axis, in moments: the middle of the moments with values. */
  at: number;
  /** The mean of its values, where the line passes. */
  mean: number;
  /** Its lowest value, the band's bottom. */
  low: number;
  /** Its highest value, the band's top. */
  high: number;
}

/**
 * Neighbouring moments put together, so a line of more moments than the plot has room for is drawn calm, through their
 * means, with their range as a band around it, rather than as a jagged scribble. A group without values is a gap.
 *
 * @param values - Each moment's value, or null.
 * @param per - How many moments each group holds.
 * @returns One entry per group, or null for a group without values.
 */
export function thinned(values: (number | null)[], per: number): (Thinned | null)[] {
  const groups: (Thinned | null)[] = [];
  const size = Math.max(1, Math.floor(per));

  for (let start = 0; start < values.length; start += size) {
    const inside: { index: number; value: number }[] = [];

    for (let index = start; index < Math.min(values.length, start + size); index += 1) {
      const value = values[index];

      if (value !== null && value !== undefined) {
        inside.push({ index, value });
      }
    }

    if (inside.length === 0) {
      groups.push(null);

      continue;
    }

    const sum = inside.reduce((total, one) => total + one.value, 0);

    groups.push({
      at: inside.reduce((total, one) => total + one.index, 0) / inside.length,
      mean: sum / inside.length,
      low: Math.min(...inside.map((one) => one.value)),
      high: Math.max(...inside.map((one) => one.value)),
    });
  }

  return groups;
}
