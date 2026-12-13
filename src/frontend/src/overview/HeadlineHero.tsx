import { type CSSProperties, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { ruleName } from "../alerts/ruleWords";
import type { Headline, HeadlineChange, ThingListItem } from "../api/types";
import { formatAge } from "../home/homeFormat";
import { readThingId, thingAddress, thingPath, type ThingKind } from "../things/thingId";
import { HelpTip } from "../ui/HelpTip";

/** Props for {@link HeadlineHero}. */
export interface HeadlineHeroProps {
  /** The headline. */
  headline: Headline;
  /** The environment shown, for the line that says what the page covers; null for every one. */
  environment: string | null;
}

/**
 * The hero of the Overview (ADR 0081): a ring of every thing watched, the verdict and the worst of it, whether that can
 * be trusted, and in Advanced the timeline of what changed since the person last looked. Its edge takes the colour of
 * the worst open level.
 *
 * @param props - The headline and the environment.
 * @returns The hero.
 */
export function HeadlineHero({ headline, environment }: HeadlineHeroProps) {
  const { verdict, ring, trust } = headline;
  const now = new Date(headline.at);

  return (
    <section className="hl-hero" data-level={verdict.level} aria-labelledby="hl-verdict" data-assistant-part="state">
      <Ring ring={ring} />
      <div className="hl-say">
        <p className="hl-where">
          {environment ?? "Every environment"} · now
          <HelpTip label="The verdict">
            Every thing Veyra watches here, with the ring drawing one segment per thing, worst first. The sentence says
            whether anything needs you and the worst of it; the line under it says whether you can trust that: how many
            things are reporting and how fresh the newest data is. A thing that stopped reporting is never counted as
            healthy.
          </HelpTip>
        </p>
        <h1 id="hl-verdict">{verdict.sentence}</h1>
        {verdict.detail && <p className="hl-detail">{verdict.detail}</p>}
        <p className="hl-trust" data-whole={trust.reporting === trust.total ? "yes" : "no"}>
          <span className="hl-dot" aria-hidden="true" />
          {trustWords(trust, now)}
        </p>
      </div>
      {headline.changes && <Timeline changes={headline.changes} since={headline.since} at={headline.at} />}
    </section>
  );
}

/** "All 14 reporting · newest data 8 s ago · 6 of 6 agents up". */
function trustWords(trust: Headline["trust"], now: Date): string {
  const reporting =
    trust.total === 0
      ? "Nothing reporting yet"
      : trust.reporting === trust.total
        ? `All ${trust.total} reporting`
        : `${trust.reporting} of ${trust.total} reporting`;
  const newest = trust.newestAt ? ` · newest data ${fresh(trust.newestAt, now)}` : "";
  const agents =
    trust.agents !== null && trust.agents > 0 && trust.agentsUp !== null
      ? ` · ${trust.agentsUp === trust.agents ? `${trust.agents}` : `${trust.agentsUp} of ${trust.agents}`} agents up`
      : "";

  return `${reporting}${newest}${agents}`;
}

/** "8 s ago" under a minute, then as {@link formatAge} says it. */
function fresh(at: string, now: Date): string {
  const seconds = Math.max(0, Math.round((now.getTime() - Date.parse(at)) / 1000));

  return seconds < 60 ? `${seconds} s ago` : `${formatAge(at, now)} ago`;
}

/** The colour of a thing in the ring. */
function toneOf(thing: ThingListItem): "silent" | "bad" | "warn" | "ok" {
  if (thing.silent) {
    return "silent";
  }

  return thing.health === "Critical" ? "bad" : thing.health === "Warning" ? "warn" : "ok";
}

/** The ring of every thing watched: a segment each, worst first from the top, each opening its thing. */
function Ring({ ring }: { ring: Headline["ring"] }) {
  const radius = 54;
  const stroke = 12;
  const size = (radius + stroke) * 2;
  const count = ring.things.length;
  // A small gap between segments while they are few enough to tell apart.
  const gap = count > 1 && count <= 60 ? 2.2 : 0;
  const healthy = ring.healthy;

  return (
    <figure className="hl-ring" aria-label={`${healthy} of ${ring.total} healthy`}>
      <svg viewBox={`0 0 ${size} ${size}`} role="group" aria-label="Every thing watched, worst first">
        <circle className="hl-ring-track" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} />
        {ring.things.map((thing, index) => {
          const share = 360 / count;
          const ref = readThingId(thing.id);
          const words = `${thing.label}: ${thing.silent ? "stopped reporting" : thing.health.toLowerCase()}`;
          const arc = (
            <path
              className={`hl-seg ${toneOf(thing)}`}
              d={arcPath(size / 2, radius, index * share + gap / 2, (index + 1) * share - gap / 2)}
              strokeWidth={stroke}
            >
              <title>{words}</title>
            </path>
          );

          return ref ? (
            <Link key={thing.id} to={thingPath(ref)} aria-label={words}>
              {arc}
            </Link>
          ) : (
            <g key={thing.id}>{arc}</g>
          );
        })}
      </svg>
      <figcaption>
        <b>{healthy}</b>
        <span>/{ring.total}</span>
        <small>healthy</small>
      </figcaption>
    </figure>
  );
}

/** An arc of the ring from one angle to another, in degrees clockwise from the top. */
function arcPath(center: number, radius: number, from: number, to: number): string {
  // A whole circle cannot be one arc: it is drawn as two halves.
  if (to - from >= 359.9) {
    return `${arcPath(center, radius, 0, 180)} ${arcPath(center, radius, 180, 360).replace(/^M[^A]+/, "")}`;
  }

  const point = (degrees: number) => {
    const radians = ((degrees - 90) * Math.PI) / 180;

    return `${(center + radius * Math.cos(radians)).toFixed(2)} ${(center + radius * Math.sin(radians)).toFixed(2)}`;
  };

  return `M ${point(from)} A ${radius} ${radius} 0 ${to - from > 180 ? 1 : 0} 1 ${point(to)}`;
}

/** Where a change of state leads: its alert, or the page of the thing that went quiet, in its own environment. */
function changeHref(change: HeadlineChange): string {
  if (change.alertId) {
    return `/alerts/${encodeURIComponent(change.alertId)}`;
  }

  const thing = change.thingId ? readThingId(change.thingId) : null;

  return thing
    ? thingAddress(thing)
    : thingPath({ kind: change.thingKind as ThingKind, environment: "", name: change.thing });
}

/** A change in a few words: "log filling", "resolved", "went quiet". */
function changeWords(change: HeadlineChange): string {
  if (change.kind === "quiet") {
    return "went quiet";
  }

  const what = change.rule ? ruleName(change.rule).toLowerCase() : "alert";

  return change.kind === "resolved" ? `${what} resolved` : what;
}

/** The clock time of an instant, as `14:05`. */
function clock(at: string): string {
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** How a change is coloured: a critical opening is bad, a warning one warn, a resolve ok, a thing gone quiet silent. */
type ChangeTone = "bad" | "warn" | "ok" | "silent";

function toneOfChange(change: HeadlineChange): ChangeTone {
  if (change.kind === "quiet") {
    return "silent";
  }

  if (change.kind === "resolved") {
    return "ok";
  }

  return change.level === "critical" ? "bad" : "warn";
}

const toneRank: Record<ChangeTone, number> = { bad: 0, warn: 1, silent: 2, ok: 3 };

/** Changes close together in time, drawn as one mark: where it sits, its changes oldest first, and its worst tone. */
interface ChangeGroup {
  left: number;
  changes: HeadlineChange[];
  tone: ChangeTone;
}

/** Marks closer than this share of the line are one mark, so a burst of changes never piles up. */
const groupGap = 0.05;

/** The changes grouped into marks along the line from the last look to now. */
function groupChanges(changes: HeadlineChange[], since: string, at: string): ChangeGroup[] {
  const from = Date.parse(since);
  const span = Math.max(1, Date.parse(at) - from);
  const ordered = [...changes].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const groups: ChangeGroup[] = [];

  for (const change of ordered) {
    const place = Math.min(1, Math.max(0, (Date.parse(change.at) - from) / span));
    const last = groups.at(-1);
    const tone = toneOfChange(change);

    if (last && place * 100 - last.left <= groupGap * 100) {
      last.changes.push(change);
      last.tone = toneRank[tone] < toneRank[last.tone] ? tone : last.tone;
    } else {
      groups.push({ left: place * 100, changes: [change], tone });
    }
  }

  return groups;
}

/** Rows the list shows before it counts the rest; a picked mark shows up to the second number. */
const rowsShown = 4;
const rowsPicked = 8;

/** The room between two lines, in pixels: their lanes and their levels are this far apart. */
const laneGap = 6;

/** How round a line's corners are, in pixels. */
const bend = 7;

/**
 * A line of the drawing: a mark's trunk down to its last row, or the branch from the trunk into another of its rows.
 * It carries the row it ends at and its mark, so pointing at a row lights its branch and its trunk.
 */
interface Wire {
  row: string;
  group: number;
  tone: ChangeTone;
  path: string;
}

/** The key of a change's row, which its line and its hover share. */
function rowKey(change: HeadlineChange): string {
  return change.alertId ?? `${change.kind}-${change.thing}-${change.at}`;
}

/**
 * A path through the points with its corners rounded, the way a line on a transit map turns.
 *
 * @param points - The corners, in order.
 * @returns The SVG path.
 */
function roundedPath(points: [number, number][]): string {
  const [first, ...rest] = points;

  if (!first) {
    return "";
  }

  let path = `M ${first[0]} ${first[1]}`;

  rest.forEach((point, index) => {
    const before = index === 0 ? first : rest[index - 1];
    const after = rest[index + 1];

    if (!before || !after) {
      path += ` L ${point[0]} ${point[1]}`;
      return;
    }

    // Stop short of the corner, then curve around it, never by more than half of either leg.
    const inLength = Math.hypot(point[0] - before[0], point[1] - before[1]);
    const outLength = Math.hypot(after[0] - point[0], after[1] - point[1]);
    const radius = Math.min(bend, inLength / 2, outLength / 2);
    const into = radius / Math.max(inLength, 1);
    const out = radius / Math.max(outLength, 1);

    path += ` L ${point[0] - (point[0] - before[0]) * into} ${point[1] - (point[1] - before[1]) * into}`;
    path += ` Q ${point[0]} ${point[1]} ${point[0] + (after[0] - point[0]) * out} ${point[1] + (after[1] - point[1]) * out}`;
  });

  return path;
}

/**
 * The lines from the marks to the rows, measured from the page. A mark's trunk drops to a level of its own, runs left
 * to a lane of its own beside the list, and runs down to the mark's last row; its other rows branch off it. The newest
 * mark has the lowest level and the innermost lane, so the trunks nest and never cross.
 */
function useWires(
  body: RefObject<HTMLDivElement | null>,
  rows: { change: HeadlineChange; group: number }[],
): { wires: Wire[]; width: number; height: number } {
  const [drawn, setDrawn] = useState<{ wires: Wire[]; width: number; height: number }>({
    wires: [],
    width: 0,
    height: 0,
  });
  const signature = rows.map((row) => `${rowKey(row.change)}@${row.group}`).join("|");

  useLayoutEffect(() => {
    const box = body.current;

    if (!box) {
      return;
    }

    const measure = () => {
      const frame = box.getBoundingClientRect();
      const list = box.querySelector<HTMLElement>(".hl-changes")?.getBoundingClientRect();
      const top = list ? list.top - frame.top : 0;
      const dotOf = (change: HeadlineChange): [number, number] => {
        const dot = box
          .querySelector<HTMLElement>(`[data-row="${CSS.escape(rowKey(change))}"] .hl-change-mark`)
          ?.getBoundingClientRect();

        return dot ? [dot.left - frame.left - 2, dot.top + dot.height / 2 - frame.top] : [0, 0];
      };
      // The marks in the order their rows come, newest first; rows of one mark are always together.
      const marks = [...new Set(rows.map((row) => row.group))];
      const wires: Wire[] = [];

      marks.forEach((group, order) => {
        const own = rows.filter((row) => row.group === group);
        const lastRow = own.at(-1);

        if (!lastRow) {
          return;
        }

        const mark = box.querySelector<HTMLElement>(`[data-group="${group}"] button`)?.getBoundingClientRect();
        const from: [number, number] = mark
          ? [mark.left + mark.width / 2 - frame.left, mark.bottom - frame.top]
          : [0, 0];
        const end = dotOf(lastRow.change);
        const level = top - laneGap * (order + 1);
        const lane = end[0] - laneGap * (order + 1) - 4;
        const worst = own.reduce<ChangeTone>((tone, row) => {
          const next = toneOfChange(row.change);

          return toneRank[next] < toneRank[tone] ? next : tone;
        }, "ok");

        wires.push({
          row: rowKey(lastRow.change),
          group,
          tone: own.length > 1 ? worst : toneOfChange(lastRow.change),
          path: roundedPath([from, [from[0], level], [lane, level], [lane, end[1]], end]),
        });

        // The other rows branch off the trunk with a small curve, in their own colour.
        own.slice(0, -1).forEach(({ change }) => {
          const to = dotOf(change);
          const radius = Math.min(bend, (to[0] - lane) / 2);

          wires.push({
            row: rowKey(change),
            group,
            tone: toneOfChange(change),
            path: `M ${lane} ${to[1] - radius} Q ${lane} ${to[1]} ${lane + radius} ${to[1]} L ${to[0]} ${to[1]}`,
          });
        });
      });

      setDrawn({ wires, width: frame.width, height: frame.height });
    };

    measure();

    if (typeof ResizeObserver === "undefined") {
      return;
    }

    const observer = new ResizeObserver(measure);
    observer.observe(box);

    return () => observer.disconnect();
    // The signature stands for the rows: they are new arrays on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [body, signature]);

  return drawn;
}

/**
 * Since you looked (Advanced): the changes of state from the last look to now. The line marks when they happened,
 * changes close together sharing one mark with their count; the newest are rows below it, each joined to its mark by a
 * line of its colour and opening its alert or its thing. Pointing at a row lights its line and mark; a click on a mark
 * lists its changes instead.
 */
function Timeline({ changes, since, at }: { changes: HeadlineChange[]; since: string; at: string }) {
  const groups = groupChanges(changes, since, at);
  const [picked, setPicked] = useState<number | null>(null);
  const [lit, setLit] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const chosen = picked !== null ? groups[picked] : undefined;
  const everyRow = groups
    .flatMap((group, index) => group.changes.map((change) => ({ change, group: index })))
    .filter((row) => picked === null || row.group === picked)
    .reverse();
  const shown = everyRow.slice(0, chosen ? rowsPicked : rowsShown);
  const earlier = everyRow.length - shown.length;
  const { wires, width, height } = useWires(body, shown);
  const litGroup = shown.find((row) => rowKey(row.change) === lit)?.group ?? null;
  // A mark's trunk ends at its last row shown, and is lit with any of its rows.
  const trunkOf = (group: number) => {
    const own = shown.filter((row) => row.group === group).at(-1);

    return own ? rowKey(own.change) : null;
  };

  return (
    <section className="hl-timeline advanced-only" aria-labelledby="hl-since">
      <h2 id="hl-since">
        Since you looked · <time dateTime={since}>{sinceWords(since, at)}</time>
      </h2>
      {groups.length === 0 ? (
        <p className="hl-quiet">Nothing changed since then.</p>
      ) : (
        <div
          className="hl-since"
          ref={body}
          style={{ "--lanes": new Set(shown.map((row) => row.group)).size } as CSSProperties}
        >
          <p className="hl-axis" aria-hidden="true">
            <span>{clock(since)}</span>
            <span>now</span>
          </p>
          <ol className="hl-marks">
            {groups.map((group, index) => {
              const count = group.changes.length;
              const first = group.changes[0];
              const last = group.changes[count - 1];
              const when =
                count === 1 || !first || !last ? clock(first?.at ?? at) : `${clock(first.at)}–${clock(last.at)}`;

              return (
                <li
                  key={`${group.left}-${first?.at}`}
                  data-group={index}
                  className={`hl-mark ${group.tone}${litGroup === index ? " on" : ""}`}
                  style={{ left: `${group.left}%` }}
                >
                  <button
                    type="button"
                    aria-pressed={picked === index}
                    aria-label={`${count} ${count === 1 ? "change" : "changes"} at ${when}`}
                    title={`${count === 1 ? "1 change" : `${count} changes`} · ${when}`}
                    onClick={() => setPicked(picked === index ? null : index)}
                  >
                    {count > 1 ? count : null}
                  </button>
                </li>
              );
            })}
          </ol>
          <svg className="hl-wires" aria-hidden="true" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
            {wires.map((wire) => (
              <path
                key={wire.row}
                data-row={wire.row}
                data-group={wire.group}
                className={`${wire.tone}${wire.row === lit || (wire.group === litGroup && wire.row === trunkOf(wire.group)) ? " on" : ""}`}
                d={wire.path}
              />
            ))}
          </svg>
          <ul className={`hl-changes${lit ? " lit" : ""}`}>
            {shown.map(({ change }) => {
              const key = rowKey(change);

              return (
                <li key={key} data-row={key} className={`${toneOfChange(change)}${key === lit ? " on" : ""}`}>
                  <Link
                    to={changeHref(change)}
                    onPointerEnter={() => setLit(key)}
                    onPointerLeave={() => setLit(null)}
                    onFocus={() => setLit(key)}
                    onBlur={() => setLit(null)}
                  >
                    <span className="hl-change-mark" aria-hidden="true" />
                    <time dateTime={change.at}>{clock(change.at)}</time>
                    <span className="hl-change-text">
                      <b>{change.thing}</b> {changeWords(change)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {(earlier > 0 || chosen) && (
            <p className="hl-earlier">
              {earlier > 0 && <span>{earlier} earlier</span>}
              {chosen && (
                <button type="button" onClick={() => setPicked(null)}>
                  Show the newest
                </button>
              )}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** "yesterday 18:40", "today 09:12". */
function sinceWords(since: string, at: string): string {
  const day = (value: string) => new Date(value).toDateString();
  const yesterday = new Date(Date.parse(at) - 86_400_000).toDateString();
  const when =
    day(since) === day(at) ? "today" : day(since) === yesterday ? "yesterday" : new Date(since).toLocaleDateString();

  return `${when} ${clock(since)}`;
}
