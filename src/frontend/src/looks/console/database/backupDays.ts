import type { MetricRange, ServerBackups } from "../../../api/types";
import { formatClock } from "../../../logs/format";
import { shiftDay } from "../../../time/zone";
import type { DayState, GridDay } from "../../../ui/instruments";

/*
 * The days of a SQL Server's backups as the day grid draws them (ADR 0058): one cell per day of the backup read's
 * 7-day grid, its state and how many backups ran, and the window a day stands for, so the Backups area can read that
 * day's backups from the server. The server counts whole UTC days (ADR 0025), so a day here is a UTC day too.
 */

/** A day as the address writes it, `YYYY-MM-DD`. */
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Whether a value from the address is a day; an edited or old value that is not one reads as none.
 *
 * @param value - The value, or null.
 * @returns True for a day such as `2026-11-26`.
 */
export function isDay(value: string | null): value is string {
  return value !== null && dayPattern.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

/**
 * The window of a day, from its midnight to the next, as the range of the backups read for that day alone.
 *
 * @param day - The day, as `YYYY-MM-DD`.
 * @returns The range, written `from~to`.
 */
export function dayRange(day: string): MetricRange {
  return `${day}T00:00:00.000Z~${shiftDay(day, 1)}T00:00:00.000Z`;
}

/**
 * The UTC day of an instant, as the server counts backups per day.
 *
 * @param instant - The instant, as an ISO string.
 * @returns The day, as `YYYY-MM-DD`.
 */
export function utcDay(instant: string): string {
  return new Date(instant).toISOString().slice(0, 10);
}

/** How many backups and the newest, in words, as "2 backups, newest 03:10". */
function countWords(count: number, newest: string | null): string {
  const backups = `${count.toLocaleString("en")} ${count === 1 ? "backup" : "backups"}`;

  return newest ? `${backups}, newest ${formatClock(newest)}` : backups;
}

/**
 * How many backups a day had. The read's days count each type exactly, but only for the days of the range; the grid
 * covers 7 days whatever the range and says per database whether a full or a differential ran and how many logs, so a
 * day before the range counts one full and one differential per database at most.
 */
function countOf(backups: ServerBackups, day: string, index: number): number {
  const counted = backups.days.find((one) => one.day === day);

  if (counted) {
    return counted.full.count + counted.differential.count + counted.log.count;
  }

  return backups.grid.databases.reduce((sum, row) => {
    const cell = row.cells[index];

    return cell ? sum + (cell.full ? 1 : 0) + (cell.differential ? 1 : 0) + cell.log : sum;
  }, 0);
}

/**
 * The days of the backup grid, oldest first and today last, each with its state, its count, and its words.
 *
 * - Today is judged by freshness, as the backup rules judge it now: red when a database is overdue, amber when one is
 *   due, with the late databases named.
 * - A past day with backups is well; one without any, while there are databases to back up, is amber: nothing ran.
 * - A day with nothing to back up is grey.
 *
 * @param backups - The backups read.
 * @returns One day per day of the grid.
 */
export function backupGridDays(backups: ServerBackups): GridDay[] {
  const days = backups.grid.days;
  const late = backups.freshness.filter((one) => one.state === "critical" || one.state === "warning");
  const overdue = late.some((one) => one.state === "critical");

  return days.map((day, index) => {
    const count = countOf(backups, day, index);
    // The backups come newest first, so the first of the day is its newest; only the range's backups are listed.
    const newest = backups.backups.find((one) => utcDay(one.finishedAt) === day)?.finishedAt ?? null;
    const words = count > 0 ? countWords(count, newest) : "No backups";

    if (index === days.length - 1 && late.length > 0) {
      const state: DayState = overdue ? "critical" : "warning";

      return { date: day, state, count, words: `${words} · ${late.map((one) => one.database).join(", ")} late` };
    }

    if (count > 0) {
      return { date: day, state: "ok", count, words };
    }

    // Today is not over, and a server without databases has nothing to back up: neither is late.
    if (backups.grid.databases.length === 0) {
      return { date: day, state: "none", count: 0, words };
    }

    if (index === days.length - 1) {
      return { date: day, state: "none", count: 0, words: "No backups yet" };
    }

    return { date: day, state: "warning", count: 0, words };
  });
}
