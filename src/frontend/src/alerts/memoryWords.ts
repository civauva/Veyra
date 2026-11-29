import type { MemoryDetails } from "../api/types";

/** What the "What Veyra saw" card of a low-memory alert shows, behind its question mark (VEY-106). */
export const memoryHelp =
  "The last day of the machine and SQL Server, up to now or to when the alert resolved: the free memory and its " +
  "lowest, how often Windows or Linux signalled low memory and for how long, the memory SQL Server holds and aims " +
  "for, and its max server memory. A signal that comes and goes while memory stays free is SQL Server trimming its " +
  "caches for a moment; one that lasts means the machine is short of memory.";

/**
 * Whether the low-memory signal was a moment that passed by itself: it never lasted more than two minutes in a row,
 * and at least a tenth of the machine's memory stayed free all day.
 *
 * @param memory - What Veyra saw.
 * @returns True for a passing moment, false for a machine short of memory, null when the figures are missing.
 */
export function passingMoment(memory: MemoryDetails): boolean | null {
  if (memory.machineBytes === null || memory.freeLowestBytes === null) {
    return null;
  }

  return memory.longestMinutes <= 2 && memory.freeLowestBytes >= memory.machineBytes / 10;
}

/**
 * The words for how often the machine signalled low memory over the day.
 *
 * @param memory - What Veyra saw.
 * @returns For example "110 times" with "never longer than a minute".
 */
export function flagWords(memory: MemoryDetails): { value: string; note: string } {
  if (memory.flagTimes === 0) {
    return { value: "Not today", note: "the signal did not come on in the last day" };
  }

  const times = memory.flagTimes === 1 ? "Once" : `${memory.flagTimes} times`;
  const note =
    memory.longestMinutes <= 1
      ? "never longer than a minute"
      : `${memory.flagMinutes} min in all, ${memory.longestMinutes} min at most in a row`;

  return { value: times, note };
}

/**
 * A memory size in gigabytes with one decimal below 100 GB, so a dip from 12 to 11.5 GB shows, and in whole
 * gigabytes above; smaller sizes in megabytes.
 *
 * @param bytes - The size.
 * @returns For example "11.5 GB", "128 GB", or "512 MB".
 */
export function memorySize(bytes: number): string {
  const gigabytes = bytes / 1024 ** 3;

  if (gigabytes < 1) {
    return `${Math.round(bytes / 1024 ** 2)} MB`;
  }

  return gigabytes < 100 ? `${Number(gigabytes.toFixed(1))} GB` : `${Math.round(gigabytes)} GB`;
}
