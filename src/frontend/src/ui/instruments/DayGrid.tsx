import { useMemo, type ReactNode } from "react";

import { Mark, useOpenLead, type LeadOf } from "./marks";
import { Readout } from "./Readout";
import { useMarkCursor } from "./useMarkCursor";
import "./instruments.css";

/** A day's worst state: red for critical, amber for a warning, blue for advice, green for well, grey for no data. */
export type DayState = "critical" | "warning" | "advice" | "ok" | "none";

/** One day of a day grid. */
export interface GridDay {
  /** The calendar day in the person's zone, as `2026-11-10`. */
  date: string;
  /** Its worst state. */
  state: DayState;
  /** How many there were, as alerts opened or backups that failed; 0 shows no number. */
  count: number;
  /** The day in words for screen readers and the readout, as "2 alerts, worst warning". */
  words: string;
}

/** Props for {@link DayGrid}. */
export interface DayGridProps {
  /** What the grid shows, as "Alerts per day"; it names the grid's surface. */
  title: string;
  /** The days, oldest first; the last is today. */
  days: GridDay[];
  /** Where a day leads: its slice, as the alerts of that day listed below. */
  day: LeadOf<GridDay>;
  /** The small label of a day's cell; the day of the month when left out, "Now" for today. */
  label?: (day: GridDay, index: number) => string;
  /** A drawing for a day's cell, such as its weather; left out for none. */
  art?: (day: GridDay) => ReactNode;
  /** More classes for the list, to change how many cells a row holds. */
  className?: string;
  /** The day picked, whose slice the area below lists, as `2026-11-10`; marked. Null or left out for none. */
  selected?: string | null;
}

/** The day as people read it, as "Wed, Nov 10". */
function dayWords(date: string): string {
  // A calendar day of the person's zone, read as UTC only to take its parts apart.
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** The day of the month, or "Now" for today. */
function defaultLabel(day: GridDay, index: number, last: number): string {
  if (index === last) {
    return "Now";
  }

  return String(new Date(`${day.date}T00:00:00Z`).getUTCDate());
}

/**
 * One cell per day (ADR 0058), coloured by its worst state, with how many and today last, as a month of alerts or a
 * week of backups. A day opens its slice. The grid is one Tab stop: the arrow keys move between the days, the readout
 * says each day and what a click opens, Enter opens it, and Escape hides the readout.
 */
export function DayGrid({ title, days, day, label, art, className, selected = null }: DayGridProps) {
  const open = useOpenLead();
  const last = days.length - 1;
  const leads = useMemo(() => days.map((one) => day(one)), [days, day]);
  const cursor = useMarkCursor({
    count: days.length,
    start: "last",
    onOpen: (index) => {
      const lead = leads[index];

      if (lead) {
        open(lead);
      }
    },
  });

  return (
    <div className="ins-days" data-instrument="day-grid">
      <div
        className="ins-plot"
        role="group"
        aria-label={`${title}: use the arrow keys to read each day`}
        {...cursor.surface}
        onPointerLeave={() => cursor.setActive(null)}
      >
        {/* A week or less sits in one row, so today never falls to a row of its own (VEY-241). */}
        <ol
          className={["ins-day-list", days.length <= 7 ? "ins-day-list-week" : "", className ?? ""]
            .filter(Boolean)
            .join(" ")}
        >
          {days.map((one, index) => {
            const words = `${one.date}: ${one.words}`;

            return (
              <li
                key={one.date}
                id={cursor.idOf(index)}
                className={[
                  "ins-day",
                  `ins-state-${one.state}`,
                  index === last ? "today" : "",
                  cursor.active === index ? "active" : "",
                  one.date === selected ? "picked" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                aria-label={words}
                aria-current={one.date === selected ? "date" : undefined}
              >
                <Mark
                  kind="day"
                  lead={leads[index] ?? null}
                  label={words}
                  className="ins-day-mark"
                  tabIndex={-1}
                  onShow={(how) => cursor.show(index, how)}
                  onBeforeOpen={() => cursor.shouldOpen(index)}
                >
                  <span className="ins-day-date" aria-hidden="true">
                    {label ? label(one, index) : defaultLabel(one, index, last)}
                  </span>
                  {art?.(one)}
                  <span className="ins-day-count" aria-hidden="true">
                    {one.count || ""}
                  </span>
                </Mark>
                {cursor.active === index && (
                  <Readout
                    title={one.date === selected ? `${dayWords(one.date)} · picked` : dayWords(one.date)}
                    lines={[{ name: one.words, value: "" }]}
                    says={leads[index]?.says}
                    side={index > days.length / 2 ? "right" : "left"}
                  />
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
