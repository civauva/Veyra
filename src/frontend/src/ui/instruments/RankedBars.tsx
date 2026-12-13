import { useMemo } from "react";

import { Mark, useOpenLead, type LeadOf } from "./marks";
import { Readout } from "./Readout";
import { useMarkCursor } from "./useMarkCursor";
import "./instruments.css";

/** One thing time or space goes to: a dependency, a statement, a file. */
export interface RankedItem {
  /** What it is, unique in the list. */
  key: string;
  /** Its name, as "payments-api · POST /charges". */
  label: string;
  /** A second, smaller line, as "1 call per request". */
  detail?: string;
  /** A short badge beside the detail, as "N+1". */
  badge?: string;
  /** How much goes to it, in the unit `format` writes. */
  value: number;
  /** How much usually goes to it, drawn as a tick on its bar; null or left out for none. */
  usual?: number | null;
  /** The bar's colour: the accent when left out, amber for a warning, red for critical. */
  tone?: "accent" | "warning" | "critical";
}

/** Props for {@link RankedBars}. */
export interface RankedBarsProps {
  /** What the bars show, as "Where the time goes"; it names the list's surface. */
  title: string;
  /**
   * The things, largest first, as the server ranked them. The instrument draws them in the order given and never
   * sorts them (ADR 0058: the browser never re-sorts rows).
   */
  items: RankedItem[];
  /** Formats a value, as `1.18 s` or `620 GB`. */
  format: (value: number) => string;
  /** The value of a full bar; the largest value or usual when left out. */
  max?: number;
  /** Where a bar leads: the dependency, statement, or file it stands for. */
  bar: LeadOf<RankedItem>;
  /**
   * Whether the values are parts of one whole, so the readout says each one's share of it; true when left out. False
   * for values that add up to nothing, such as how full each volume is.
   */
  shares?: boolean;
  /** Whether the names are code, as SQL Server's wait types, drawn in mono; false when left out. */
  mono?: boolean;
}

/**
 * Where time or space goes, largest first (ADR 0058): one bar per thing with its value, and a tick where it usually is.
 * A bar opens what it stands for. The list is one Tab stop: the arrow keys move between the bars, the readout says each
 * one's value, its usual, and what a click opens, Enter opens it, and Escape hides the readout.
 */
export function RankedBars({ title, items, format, max, bar, shares = true, mono = false }: RankedBarsProps) {
  const open = useOpenLead();
  const leads = useMemo(() => items.map((item) => bar(item)), [items, bar]);
  const top = max ?? Math.max(0, ...items.map((item) => Math.max(item.value, item.usual ?? 0)));
  const total = items.reduce((sum, item) => sum + item.value, 0);
  const cursor = useMarkCursor({
    count: items.length,
    onOpen: (index) => {
      const lead = leads[index];

      if (lead) {
        open(lead);
      }
    },
  });

  return (
    <div className={mono ? "ins-ranked ins-ranked-mono" : "ins-ranked"} data-instrument="ranked-bars">
      <div
        className="ins-plot"
        role="group"
        aria-label={`${title}: use the arrow keys to read each bar`}
        {...cursor.surface}
        onPointerLeave={() => cursor.setActive(null)}
      >
        <ol className="ins-ranked-list">
          {items.map((item, index) => {
            const share = top > 0 ? Math.min(100, (item.value / top) * 100) : 0;
            const usual = item.usual === null || item.usual === undefined || top <= 0 ? null : (item.usual / top) * 100;
            const words = `${item.label}: ${format(item.value)}${
              item.usual === null || item.usual === undefined ? "" : `, usually ${format(item.usual)}`
            }`;

            return (
              <li
                key={item.key}
                id={cursor.idOf(index)}
                className={cursor.active === index ? "ins-ranked-item active" : "ins-ranked-item"}
                aria-label={words}
              >
                <Mark
                  kind="bar"
                  lead={leads[index] ?? null}
                  label={words}
                  className="ins-ranked-mark"
                  tabIndex={-1}
                  onShow={(how) => cursor.show(index, how)}
                  onBeforeOpen={() => cursor.shouldOpen(index)}
                >
                  <span className="ins-ranked-name">
                    <b>{item.label}</b>
                    {(item.detail || item.badge) && (
                      <small>
                        {item.detail}
                        {item.badge && <em className="ins-badge">{item.badge}</em>}
                      </small>
                    )}
                  </span>
                  <span className={`ins-ranked-track ins-tone-${item.tone ?? "accent"}`} aria-hidden="true">
                    <i style={{ width: `${share}%` }} />
                    {usual !== null && <u style={{ left: `${Math.min(100, usual)}%` }} />}
                  </span>
                  <span className="ins-ranked-value">{format(item.value)}</span>
                </Mark>
                {cursor.active === index && (
                  <Readout
                    title={item.label}
                    lines={[
                      { name: "Now", value: format(item.value) },
                      ...(item.usual === null || item.usual === undefined
                        ? []
                        : [{ name: "Usually", value: format(item.usual) }]),
                      ...(shares && total > 0
                        ? [{ name: "Share", value: `${Math.round((item.value / total) * 100)}%` }]
                        : []),
                    ]}
                    says={leads[index]?.says}
                    side="right"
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
