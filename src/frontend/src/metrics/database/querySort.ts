import type { QuerySort } from "../../api/types";
import type { TableSort } from "../../ui/instruments";

/** The measures the queries read ranks statements by; the Statements table's sortable columns carry these keys. */
const querySorts: readonly QuerySort[] = ["totalTime", "cpu", "reads", "runs", "timePerRun"];

/**
 * The `sort` the queries read takes for the order a heading of the Statements table asks for (VEY-66). The server
 * ranks each measure highest first and nothing else, so the direction does not change the request; any column it
 * cannot rank by, or an edited address, asks for its default, the total time.
 *
 * @param sort - The order the address holds, as `reads.desc`, or null.
 * @returns The server's sort name.
 */
export function querySortOf(sort: TableSort | null): QuerySort {
  const key = sort?.key;

  return querySorts.find((one) => one === key) ?? "totalTime";
}

/**
 * The order the Statements table's headings show for the sort the server ranked by: highest first, as it ranks.
 *
 * @param sort - The server's sort name.
 * @returns The table's order.
 */
export function statementSort(sort: QuerySort): TableSort {
  return { key: sort, direction: "desc" };
}

/** What each order puts first, in words for a list's heading. */
const orderWords: Record<QuerySort, string> = {
  totalTime: "the most time first",
  timePerRun: "the slowest run first",
  reads: "the most reads first",
  cpu: "the most CPU first",
  runs: "the most runs first",
};

/**
 * The order the server ranked statements by, in words, so a list that a figure opened with an order says it keeps it.
 *
 * @param sort - The server's sort name.
 * @returns The words, as `the most reads first`.
 */
export function queryOrderWords(sort: QuerySort): string {
  return orderWords[sort];
}
