import type { Deadlock, DeadlockProcess, DeadlockResource } from "../../../api/types";

/** Props for {@link DeadlockGraph}. */
export interface DeadlockGraphProps {
  /** The deadlock. */
  deadlock: Deadlock;
  /** Says it in words for a screen reader: who lost to whom, over what. */
  label: string;
}

/** The drawing's units: one column per session, its box on top and the resource it held under it. */
const column = 150;
const boxWidth = 116;
const sessionTop = 14;
const sessionHeight = 46;
const resourceTop = 112;
const resourceHeight = 40;
const height = 166;

/** A holder or waiter as the server names it, `p55 (X)`: the process. */
function processOf(entry: string): string {
  return entry.split(" ")[0] ?? entry;
}

/** One column: a session, and the first resource it held, under it. */
interface Column {
  process: DeadlockProcess | null;
  resource: DeadlockResource | null;
}

/**
 * A deadlock as a picture (ADR 0062), as its mockup drew it: each session in a box on top, the victim first in red and
 * the session that won in amber, the resource it held under it with a solid "holds" arrow up to it, and a dashed
 * "waits for" arrow from each session down to the resource the other held, in the session's colour, so the circle
 * they closed shows as a cross.
 *
 * @param props - The deadlock and its words.
 */
export function DeadlockGraph({ deadlock, label }: DeadlockGraphProps) {
  const processes = [...deadlock.processes].sort((a, b) => Number(b.victim) - Number(a.victim));
  const used = new Set<DeadlockResource>();
  const columns: Column[] = processes.map((process) => {
    const resource =
      deadlock.resources.find(
        (one) => !used.has(one) && one.holders.some((holder) => processOf(holder) === process.id),
      ) ?? null;

    if (resource) {
      used.add(resource);
    }

    return { process, resource };
  });

  // A resource no session held stands in a column of its own.
  for (const resource of deadlock.resources.filter((one) => !used.has(one))) {
    columns.push({ process: null, resource });
  }

  const width = Math.max(1, columns.length) * column;
  const centre = (index: number) => index * column + column / 2;
  const columnOf = (resource: DeadlockResource) => columns.findIndex((one) => one.resource === resource);
  const waits = columns.flatMap((one, from) =>
    one.process
      ? deadlock.resources
          .filter((resource) => resource.waiters.some((waiter) => processOf(waiter) === one.process?.id))
          .map((resource) => ({ from, to: columnOf(resource), victim: one.process?.victim ?? false }))
          .filter((wait) => wait.to >= 0)
      : [],
  );

  return (
    <svg className="ex-deadlock" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
      <defs>
        <marker
          id="ex-deadlock-head"
          viewBox="0 0 10 10"
          refX="9"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M0,0 L10,5 L0,10 z" className="ex-deadlock-head" />
        </marker>
      </defs>
      {columns.map((one, index) => {
        const x = centre(index);

        return (
          <g key={one.process?.id ?? `resource-${index}`}>
            {one.resource && (
              <g className="ex-deadlock-resource">
                <rect x={x - boxWidth / 2} y={resourceTop} width={boxWidth} height={resourceHeight} rx="8" />
                <text x={x} y={resourceTop + 24} textAnchor="middle">
                  {tableOf(one.resource.target)}
                </text>
                <title>{`${one.resource.kind} lock on ${one.resource.target}`}</title>
              </g>
            )}
            {one.process && one.resource && (
              <>
                <line
                  className="ex-deadlock-holds"
                  x1={x}
                  y1={resourceTop - 2}
                  x2={x}
                  y2={sessionTop + sessionHeight + 2}
                  markerEnd="url(#ex-deadlock-head)"
                />
                <text className="ex-deadlock-word" x={x + 6} y={90}>
                  holds
                </text>
              </>
            )}
            {one.process && (
              <g className={one.process.victim ? "ex-deadlock-session victim" : "ex-deadlock-session won"}>
                <rect x={x - boxWidth / 2} y={sessionTop} width={boxWidth} height={sessionHeight} rx="10" />
                <text className="ex-deadlock-name" x={x} y={sessionTop + 19} textAnchor="middle">
                  Session {one.process.session}
                </text>
                <text className="ex-deadlock-program" x={x} y={sessionTop + 35} textAnchor="middle">
                  {`${shortProgram(one.process.program)} · ${one.process.victim ? "ended" : "won"}`}
                </text>
                <title>{one.process.name || one.process.program}</title>
              </g>
            )}
          </g>
        );
      })}
      {waits.map((wait, index) => {
        const leftward = wait.to < wait.from;
        const x1 = centre(wait.from) + (leftward ? -boxWidth / 2 + 4 : boxWidth / 2 - 4);
        const x2 = centre(wait.to) + (leftward ? boxWidth / 2 - 4 : -boxWidth / 2 + 4);

        return (
          <line
            key={`${wait.from}-${wait.to}`}
            className={wait.victim ? "ex-deadlock-waits victim" : "ex-deadlock-waits won"}
            x1={x1}
            y1={sessionTop + sessionHeight - 4}
            x2={x2}
            y2={resourceTop + 2}
            markerEnd="url(#ex-deadlock-head)"
          >
            <title>{index === 0 ? "Waited for it" : "Waited for it too"}</title>
          </line>
        );
      })}
      {waits.length > 0 && (
        <text
          className="ex-deadlock-word"
          x={(centre(waits[0]?.from ?? 0) + centre(waits[0]?.to ?? 0)) / 2}
          y={80}
          textAnchor="middle"
        >
          waits for
        </text>
      )}
    </svg>
  );
}

/** A table's name without its database, schema, and index: `Board` of `VPower.dbo.Board · PK_Board`. */
function tableOf(target: string): string {
  const table = target.split(" · ")[0] ?? target;

  return table.split(".").at(-1) ?? table;
}

/** A program's name short enough for its box. */
function shortProgram(program: string): string {
  const name = program || "a client";

  return name.length > 15 ? `${name.slice(0, 14)}…` : name;
}
