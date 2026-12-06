import { localDay, zoneParts } from "../../time/zone";

/** Two digits, as a clock writes them. */
const two = (value: number) => String(value).padStart(2, "0");

const counts = new Intl.NumberFormat("en-US");

/**
 * The clock time of an instant in the display zone, as `14:03`.
 *
 * @param instant - The instant.
 * @returns Hours and minutes.
 */
export function clockOf(instant: Date | string | number): string {
  const parts = zoneParts(instant);

  return `${two(parts.hour)}:${two(parts.minute)}`;
}

/**
 * The day of an instant in the display zone, short, as `11/26`.
 *
 * @param instant - The instant.
 * @returns Month and day.
 */
export function dayOf(instant: Date | string | number): string {
  return localDay(instant).slice(5).replace("-", "/");
}

/**
 * A moment as an instrument's axis or readout names it: its clock time when the instrument covers one day, and its
 * day before the clock when it covers several.
 *
 * @param instant - The moment.
 * @param first - The first moment the instrument shows.
 * @param last - The last moment the instrument shows.
 * @returns For example `14:03`, or `11/26 14:03`.
 */
export function momentOf(instant: Date | string | number, first: Date | string | number, last: Date | string | number) {
  return localDay(first) === localDay(last) ? clockOf(instant) : `${dayOf(instant)} ${clockOf(instant)}`;
}

/**
 * An axis label: clock times within two days, days beyond.
 *
 * @param instant - The moment the label stands at.
 * @param first - The first moment the instrument shows.
 * @param last - The last moment the instrument shows.
 * @returns For example `14:00`, or `11/26`.
 */
export function axisOf(instant: Date | string | number, first: Date | string | number, last: Date | string | number) {
  const days = (new Date(last).getTime() - new Date(first).getTime()) / 86_400_000;

  return days > 2 ? dayOf(instant) : clockOf(instant);
}

/**
 * A duration as people read it: microseconds below a millisecond, whole milliseconds below a second, then seconds.
 *
 * @param milliseconds - The duration.
 * @returns For example `850 µs`, `412 ms`, or `1.84 s`.
 */
export function formatMs(milliseconds: number): string {
  if (milliseconds < 1) {
    return `${Math.round(milliseconds * 1000)} µs`;
  }

  if (milliseconds < 1000) {
    return `${Math.round(milliseconds)} ms`;
  }

  const seconds = milliseconds / 1000;

  return `${seconds < 10 ? seconds.toFixed(2) : seconds.toFixed(1)} s`;
}

/**
 * A count with thousands separated, as `1,284`.
 *
 * @param value - The count.
 * @returns The count in words people read.
 */
export function formatNumber(value: number): string {
  return counts.format(value);
}

/**
 * Where an axis label is anchored: the first at its start and the last at its end, so both stay inside the plot.
 *
 * @param place - The label's place, from 0.
 * @param count - How many labels the axis has.
 * @returns The SVG text anchor.
 */
export function anchorOf(place: number, count: number): "start" | "end" | "middle" {
  if (place === 0) {
    return "start";
  }

  return place === count - 1 ? "end" : "middle";
}
