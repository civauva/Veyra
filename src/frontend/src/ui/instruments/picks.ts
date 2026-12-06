import { useCallback, useEffect } from "react";
import { useSearchParams } from "react-router";

/** A window picked by dragging across a time chart, as ISO instants. */
export interface TimePick {
  /** Its start. */
  from: string;
  /** Its end. */
  to: string;
}

/** A time span and a band of values picked by dragging a box across a dot chart, as durations in milliseconds. */
export interface BandPick extends TimePick {
  /** The lowest value of the band. */
  low: number;
  /** The highest value of the band. */
  high: number;
}

/** Cells picked on a heat map: a time span and the rows it covers, by their keys, top to bottom. */
export interface CellPick extends TimePick {
  /** The rows' keys, as the heat map's rows name them. */
  rows: string[];
}

/** How a pick is written into the address and read back. */
export interface PickCodec<P extends TimePick> {
  /** Writes a pick as one search parameter's value. */
  write: (pick: P) => string;
  /** Reads a value back; null for anything that is not a pick of this kind, so an edited link never breaks a page. */
  read: (value: string) => P | null;
}

/** Whether a value is an instant the browser can read. */
function isInstant(value: string | undefined): value is string {
  return value !== undefined && value !== "" && !Number.isNaN(Date.parse(value));
}

/** The window part of a pick, read from the first two parts of its value. */
function windowOf(parts: string[]): TimePick | null {
  const [from, to] = parts;

  if (!isInstant(from) || !isInstant(to) || Date.parse(from) >= Date.parse(to)) {
    return null;
  }

  return { from, to };
}

/** A window, written as `from~to`. */
export const timePick: PickCodec<TimePick> = {
  write: (pick) => `${pick.from}~${pick.to}`,
  read: (value) => windowOf(value.split("~")),
};

/** A window and a band of values, written as `from~to~low~high`. */
export const bandPick: PickCodec<BandPick> = {
  write: (pick) => `${pick.from}~${pick.to}~${pick.low}~${pick.high}`,
  read: (value) => {
    const parts = value.split("~");
    const window = windowOf(parts);
    const low = Number(parts[2]);
    const high = Number(parts[3]);

    if (!window || parts.length !== 4 || !Number.isFinite(low) || !Number.isFinite(high) || low > high) {
      return null;
    }

    return { ...window, low, high };
  },
};

/**
 * Rows' keys read back from `row,row`; null when one is not encoded rightly, as a hand-edited `%E0`, which the
 * browser cannot decode: the pick is then none rather than a page that breaks.
 */
function rowsOf(text: string): string[] | null {
  try {
    return text.split(",").map(decodeURIComponent);
  } catch {
    return null;
  }
}

/**
 * Cells of a heat map, written as `from~to~row,row`, each row's key encoded. With `windowAlone`, a window without
 * rows, `from~to`, is a pick too and covers every row, as a moment of another chart leads to a service's Routes.
 *
 * @param windowAlone - Whether a window without rows is a pick.
 * @returns The codec.
 */
export function cellCodec(windowAlone: boolean): PickCodec<CellPick> {
  return {
    write: (pick) =>
      windowAlone && pick.rows.length === 0
        ? `${pick.from}~${pick.to}`
        : `${pick.from}~${pick.to}~${pick.rows.map(encodeURIComponent).join(",")}`,
    read: (value) => {
      const parts = value.split("~");
      const window = windowOf(parts);
      const [, , rows] = parts;

      if (!window || parts.length > 3) {
        return null;
      }

      if (!rows) {
        return windowAlone ? { ...window, rows: [] } : null;
      }

      const keys = rowsOf(rows);

      return keys ? { ...window, rows: keys } : null;
    },
  };
}

/** A window and rows of a heat map, written as `from~to~row,row`, each row's key encoded; rows are needed. */
export const cellPick: PickCodec<CellPick> = cellCodec(false);

/** How {@link usePick} reads a pick. */
export interface PickOptions {
  /**
   * The window the instrument shows. A pick that does not overlap it, as one left in the address after the range
   * changed, is no pick and leaves the address, rather than narrowing the screen to nothing. Any overlap keeps it: a
   * chart's steps are aligned, so its first one may start a little before the window does. Null or left out while
   * the window is not known, as before a heat map has answered, which keeps the pick.
   */
  within?: TimePick | null;
}

/**
 * Whether two windows share any time, ends excluded: one that ends as the other starts shares none.
 *
 * @param pick - A pick's window.
 * @param window - The other window.
 * @returns True when they overlap.
 */
export function overlaps(pick: TimePick, window: TimePick): boolean {
  return Date.parse(pick.from) < Date.parse(window.to) && Date.parse(pick.to) > Date.parse(window.from);
}

/** What {@link usePick} gives a screen. */
export interface PickState<P extends TimePick> {
  /** The pick the address holds, or null. */
  pick: P | null;
  /** Puts a pick into the address, replacing the one there; the shared time range stays as it is. */
  setPick: (pick: P) => void;
  /** Takes the pick out of the address. */
  clear: () => void;
  /**
   * Makes the pick's window the shared time range on purpose ("Use as range", ADR 0022) and takes the pick out, since
   * the whole range is then the pick.
   */
  asRange: () => void;
}

/**
 * A pick on an instrument, kept in the address (ADR 0058), so Back, a reload, and a shared link show the same view. The
 * pick filters the area below the instrument; it never changes the shared time range by itself. Each instrument that
 * picks on one screen uses a key of its own.
 *
 * @param codec - How the pick is written: {@link timePick}, {@link bandPick}, or {@link cellPick}.
 * @param key - The search parameter, `pick` when left out.
 * @param options - The window the instrument shows, so a pick outside it is dropped.
 * @returns The pick and the ways to change it.
 *
 * @example
 * const { pick, setPick, clear, asRange } = usePick(cellPick, "cells");
 * <HeatMap … pick={pick} onPick={setPick} />
 * {pick && <PickChip label={…} onClear={clear} onUseAsRange={asRange} />}
 */
export function usePick<P extends TimePick>(
  codec: PickCodec<P>,
  key: string = "pick",
  options: PickOptions = {},
): PickState<P> {
  const [params, setParams] = useSearchParams();
  const value = params.get(key);
  const read = value === null ? null : codec.read(value);
  const { within } = options;
  const outside = read !== null && within !== undefined && within !== null && !overlaps(read, within);
  const pick = outside ? null : read;

  // A pick outside the window leaves the address too, so a link copied now does not carry it.
  useEffect(() => {
    if (!outside) {
      return;
    }

    setParams(
      (current) => {
        const kept = new URLSearchParams(current);

        kept.delete(key);

        return kept;
      },
      { replace: true },
    );
  }, [key, outside, setParams]);

  const setPick = useCallback(
    (next: P) =>
      setParams((current) => {
        const kept = new URLSearchParams(current);

        kept.set(key, codec.write(next));

        return kept;
      }),
    [codec, key, setParams],
  );

  const clear = useCallback(
    () =>
      setParams((current) => {
        const kept = new URLSearchParams(current);

        kept.delete(key);

        return kept;
      }),
    [key, setParams],
  );

  const asRange = useCallback(() => {
    if (!pick) {
      return;
    }

    setParams((current) => {
      const kept = new URLSearchParams(current);

      // The shared range lives in the address as `range`, or as `from` and `to` (ADR 0022); a moment looked around
      // belongs to the old range.
      for (const name of ["range", "from", "to", "around", key]) {
        kept.delete(name);
      }

      kept.set("from", pick.from);
      kept.set("to", pick.to);

      return kept;
    });
  }, [key, pick, setParams]);

  return { pick, setPick, clear, asRange };
}
