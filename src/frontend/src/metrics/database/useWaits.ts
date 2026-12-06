import { instrumentsApi, type WaitedStatements, type WaitsByHour } from "../../api/client";
import type { MetricRange } from "../../api/types";
import type { CellPick } from "../../ui/instruments";
import { useMetricData, type MetricDataState } from "../useMetricData";
import { rangeWindow } from "../metricRange";
import { windowBefore } from "./waitsWords";

/** The most categories SQL Server's waits fall into, so the Simple view reads every one of them. */
const allCategories = 100;

/** What the Waits area's Simple part reads: the range's waits per category and the window before's. */
export interface WaitShares {
  /** The range's waits per category, or null before the first answer. */
  now: MetricDataState<WaitsByHour>;
  /** The window before's, for the usual; null data when it sent nothing then. */
  before: MetricDataState<WaitsByHour>;
}

/**
 * A SQL Server's waits per category over the range and over the window as long just before it, for the Waits area's
 * sentence and figures (ADR 0058): the server adds the wait types up into categories and ranks them.
 *
 * @param engine - The engine.
 * @param server - The server.
 * @param range - The shared range.
 * @returns Both reads.
 */
export function useWaitShares(engine: string, server: string, range: MetricRange): WaitShares {
  const now = useMetricData(`waits-categories-${engine}-${server}-${range}`, (signal) =>
    instrumentsApi.waitsByHour(engine, server, range, { group: "category", limit: allCategories }, signal),
  );
  const before = useMetricData(`waits-before-${engine}-${server}-${range}`, (signal) =>
    instrumentsApi.waitsByHour(
      engine,
      server,
      windowBefore(range, Date.now()),
      { group: "category", limit: allCategories },
      signal,
    ),
  );

  return { now, before };
}

/**
 * A SQL Server's waits per step for the heat map, a row per wait type or per category, as many steps as the map asks.
 *
 * @param engine - The engine.
 * @param server - The server.
 * @param range - The shared range.
 * @param options - The steps, the rows' grouping, whether the idle waits of the server's own tasks are listed, and
 * whether to wait, as until the map's width is measured, so it reads once at the steps it has room for.
 * @returns The waits.
 */
export function useWaitsByHour(
  engine: string,
  server: string,
  range: MetricRange,
  options: { steps: number; group: "type" | "category"; system: boolean; waiting?: boolean },
): MetricDataState<WaitsByHour> {
  return useMetricData(
    `waits-by-hour-${engine}-${server}-${range}-${options.group}`,
    (signal) =>
      instrumentsApi.waitsByHour(
        engine,
        server,
        range,
        { steps: options.steps, group: options.group, system: options.system },
        signal,
      ),
    // A new width asks again but keeps the map on screen until the answer arrives.
    { choices: `${options.steps}-${options.system}`, waiting: options.waiting },
  );
}

/**
 * The statements that waited in the cells picked, or in the whole range without a pick, sorted on the server. While the
 * pick's wait types are unknown, as a picked category before the heat map answers, nothing is read.
 *
 * @param engine - The engine.
 * @param server - The server.
 * @param range - The shared range, read when nothing is picked.
 * @param pick - The cells picked, or null.
 * @param types - The wait types the pick stands for, or null while they are unknown.
 * @param sort - The order, as the read names it, such as `-waited`.
 * @returns The statements; null data while held.
 */
export function useWaitedStatements(
  engine: string,
  server: string,
  range: MetricRange,
  pick: CellPick | null,
  types: string[] | null,
  sort: string,
): MetricDataState<WaitedStatements | null> {
  const window: MetricRange = pick ? `${pick.from}~${pick.to}` : range;
  const held = types === null;

  return useMetricData<WaitedStatements | null>(
    // Held is its own key, so the types' arrival starts one read rather than changing a running one.
    `waited-${engine}-${server}-${window}${held ? "-held" : ""}`,
    (signal) => {
      if (held) {
        return Promise.resolve(null);
      }

      const { from, to } = rangeWindow(window, Date.now());

      return instrumentsApi.waitedStatements(engine, server, { from, to, types, sort }, signal);
    },
    { choices: `${types?.join(",") ?? ""}|${sort}`, paused: held },
  );
}
