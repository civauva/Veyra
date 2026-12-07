import { useSearchParams } from "react-router";

import type { AlertSummary } from "../api/types";
import { WeatherIcon } from "../home/WeatherIcon";
import { severityWord } from "../home/homeFormat";
import { carryTime } from "../time/carryTime";
import { DayGrid, type GridDay } from "../ui/instruments";
import "./weatherDays.css";

/** Props for {@link WeatherDays}. */
interface WeatherDaysProps {
  /** One entry per day in the person's zone, oldest first, as the alert summary gives them; the last is today. */
  days: AlertSummary["days"];
  /** An extra class for the list, to change how many cells a row holds. */
  className?: string;
  /**
   * The address of a day's slice: the Alerts screen listing the alerts that opened that day (ADR 0058). Left out, as
   * from the home wall, the Alerts screen's list of that day, keeping the range in the address.
   */
  dayHref?: (date: string) => string;
  /** The day picked, as `2026-11-10`, whose alerts the list below shows; marked. */
  selected?: string | null;
}

/**
 * One cell per day with the weather of its worst alert and how many opened, today last, on the shared day grid
 * (ADR 0058). Shared by the weather log of the Alerts screen and the month on the home wall (VEY-24), so both read the
 * same. A day with alerts opens its slice: the Alerts screen listing the alerts that opened that day. A day without
 * alerts stands for nothing more.
 */
export function WeatherDays({ days, className, dayHref, selected = null }: WeatherDaysProps) {
  const [params] = useSearchParams();
  const hrefOf = dayHref ?? ((date: string) => carryTime(`/alerts?day=${date}`, params));
  const last = days.length - 1;
  const grid: GridDay[] = days.map((day) => ({
    date: day.date,
    state: stateOf(day.worst),
    count: day.count,
    words: wordsOf(day),
  }));

  return (
    <DayGrid
      title="Alerts per day"
      days={grid}
      day={(day) => (day.count > 0 ? { href: hrefOf(day.date), says: "Click to list that day's alerts" } : null)}
      selected={selected}
      className={className ? `log-days ${className}` : "log-days"}
      label={(day, index) => labelOf(day.date, index === last)}
      art={(day) => <WeatherIcon kind={weatherOf(day.state)} size={20} />}
    />
  );
}

/** A day's worst alert as a state: critical is the storm, a warning the shower, advice a cloud (ADR 0061). */
function stateOf(worst: AlertSummary["days"][number]["worst"]): GridDay["state"] {
  switch (worst) {
    case "Critical":
      return "critical";
    case "Warning":
      return "warning";
    case "Advice":
      return "advice";
    case null:
      return "none";
  }
}

/** The weather a day's state draws. */
function weatherOf(state: GridDay["state"]): "storm" | "shower" | "cloud" | "sun" {
  switch (state) {
    case "critical":
      return "storm";
    case "warning":
      return "shower";
    case "advice":
      return "cloud";
    default:
      return "sun";
  }
}

/** A day in words, as "2 alerts, worst warning". */
function wordsOf(day: AlertSummary["days"][number]): string {
  if (day.count === 0) {
    return "no alerts";
  }

  return `${day.count} ${day.count === 1 ? "alert" : "alerts"}${day.worst ? `, worst ${severityWord(day.worst)}` : ""}`;
}

/** The small label of a day: "Now" for today, the month on its first day, otherwise the day of the month. */
function labelOf(date: string, today: boolean): string {
  if (today) {
    return "Now";
  }

  // A calendar day of the person's zone, as the summary gives it; read as UTC only to take its parts apart.
  const day = new Date(`${date}T00:00:00Z`);

  return day.getUTCDate() === 1
    ? day.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })
    : String(day.getUTCDate());
}
