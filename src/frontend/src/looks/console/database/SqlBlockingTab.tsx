import { Link, useLocation, useSearchParams } from "react-router";
import { usePageParams } from "../../../ui/embedded";

import { rulePath } from "../../../alerts/rulePath";
import type { ServerBlockingChain, ServerOverview } from "../../../api/types";
import { showPart } from "../../../metrics/database/drill";
import { areaHref, liveAtHref } from "../../../metrics/database/leads";
import { HelpTip } from "../../../ui/HelpTip";
import { SensitiveText } from "../../../ui/HiddenValue";
import { DataTable, TimeChart, type TableColumn } from "../../../ui/instruments";
import { useViewMode } from "../../../ui/ViewToggle";
import { seriesOver, SqlFigure, timeWords, waitClock } from "./sqlParts";

/** Props for {@link SqlBlockingTab}. */
export interface SqlBlockingTabProps {
  /** The overview read, which carries the chains of the latest live read. */
  overview: ServerOverview;
}

/** The address's key of the head blocker whose tree is open. */
const chainKey = "chain";

/**
 * Blocking on a SQL Server (VEY-75, reference screenshot 3): the figures, the sessions at the head of each chain, the
 * tree under the chosen one with its statement, and blocked sessions over the range. The waits have their own area.
 * The episodes and deadlocks of the range follow below, from the area every look shares.
 *
 * The chosen head blocker is in the address (`chain`), so Back and a shared link open the same tree. In Simple, where
 * the tree is not shown, a head blocker opens Live, where it can be ended. A moment of the chart opens Live as it was.
 */
export function SqlBlockingTab({ overview }: SqlBlockingTabProps) {
  const { engine = "", server = "" } = usePageParams();
  const [params, setParams] = useSearchParams();
  const { pathname } = useLocation();
  const [mode] = useViewMode();
  const chains = overview.blocking.chains;
  const asked = params.get(chainKey);
  const chosenId = Number(asked);
  // A head blocker named in the address that the latest read no longer has is said to be gone, not swapped for another.
  const gone = asked !== null && !chains.some((chain) => chain.headSessionId === chosenId);
  const chosen = gone ? undefined : (chains.find((chain) => chain.headSessionId === chosenId) ?? chains[0]);
  const blocked = chains.reduce((sum, chain) => sum + chain.blockedCount, 0);
  const longest = [...chains].sort((a, b) => (b.waitSeconds ?? 0) - (a.waitSeconds ?? 0))[0];
  const live = areaHref(engine, server, "live", params);

  /** This area with a head blocker chosen, keeping everything else the address holds. */
  function chainHref(chain: ServerBlockingChain): string {
    const next = new URLSearchParams(params);

    next.set(chainKey, String(chain.headSessionId));

    return `${pathname}?${next.toString()}`;
  }

  const columns: TableColumn<ServerBlockingChain>[] = [
    { key: "spid", title: "SPID", cell: (chain) => chain.headSessionId },
    { key: "database", title: "Database", cell: (chain) => chain.database ?? "—" },
    { key: "login", title: "Login", priority: 3, cell: (chain) => chain.login ?? "—" },
    {
      key: "wait",
      title: "Wait type",
      priority: 2,
      cell: (chain) => <span className="mono">{chain.waitType ?? "—"}</span>,
    },
    {
      key: "waited",
      title: "Wait time",
      align: "end",
      cell: (chain) => <span className="mono">{waitClock(chain.waitSeconds)}</span>,
    },
    { key: "blocked", title: "Blocked", align: "end", cell: (chain) => chain.blockedCount },
    {
      key: "statement",
      title: "SQL text",
      priority: 3,
      cell: (chain) => (
        <span className="mono sq-statement">
          <SensitiveText value={chain.statement}>{chain.statement ?? "—"}</SensitiveText>
        </span>
      ),
    },
  ];

  return (
    <>
      <section className="sq-figures sq-figures-five" aria-label="Figures">
        <SqlFigure
          icon="lock"
          label="Blocking sessions"
          value={chains.length}
          detail="at the head of a chain now"
          tone={chains.length > 0 ? "bad" : undefined}
          help="Sessions that hold a lock others wait for, and wait for nothing themselves, in the latest live read."
          onOpen={() => showPart("sq-chains-card")}
        />
        <SqlFigure
          icon="users"
          label="Blocked sessions"
          value={blocked}
          detail="waiting behind them"
          line={overview.blocking.blockedLine}
          tone={blocked > 0 ? "warn" : undefined}
          help="Sessions waiting for a lock now, directly or behind another blocked session, and over the range."
          onOpen={() => showPart(blocked > 0 && mode === "advanced" ? "sq-tree-card" : "sq-blocked-range-card")}
        />
        <SqlFigure
          icon="close"
          label="Deadlocks"
          value={overview.blocking.deadlocks}
          detail="in the range"
          help="Sessions SQL Server ended because each waited for the other. Advanced lists each one with its graph; Simple leads to how to fix them."
          // The deadlocks' list is Advanced, so Simple leads to what they mean and how to fix them.
          href={
            mode === "advanced"
              ? undefined
              : `${rulePath("db-deadlocks", { kind: "database", name: `${engine} ${server}` })}#fix`
          }
          onOpen={mode === "advanced" ? () => showPart("blocking-deadlocks-part") : undefined}
        />
        <SqlFigure
          advanced
          icon="clock"
          label="Total wait time"
          value={timeWords(overview.waits.totalSeconds)}
          detail="idle waits left out"
          help="How long sessions waited in the range, all wait types together, idle waits left out. Waits shows each type over time."
          href={areaHref(engine, server, "waits", params)}
        />
        <SqlFigure
          advanced
          icon="activity"
          label="Largest blocker"
          value={longest ? `SPID ${longest.headSessionId}` : "—"}
          detail={longest ? `blocking for ${timeWords(longest.waitSeconds)}` : "nothing is blocked"}
          help="The head blocker whose chain has waited longest. Open it for its tree and its statement."
          onOpen={
            longest
              ? () => {
                  const next = new URLSearchParams(params);

                  next.set(chainKey, String(longest.headSessionId));
                  setParams(next);
                  showPart("sq-tree-card");
                }
              : undefined
          }
        />
      </section>

      <div className="sq-row sq-row-main">
        <section id="sq-chains-card" className="cn-card" aria-labelledby="sq-chains" tabIndex={-1}>
          <header>
            <h2 id="sq-chains">Active blocking sessions</h2>
            <HelpTip label="Active blocking sessions">
              The session at the head of each chain in the latest live read: what it runs, what it waits for, and how
              many sessions wait behind it. Choose one to see its tree and statement; in Simple, it opens Live, where it
              can be ended.
            </HelpTip>
            <Link className="link-button cn-meta" to={live}>
              Open Live →
            </Link>
          </header>
          {chains.length === 0 ? (
            <p className="cn-empty">Nothing is blocked in the latest live read.</p>
          ) : (
            <DataTable
              label="Head blockers"
              columns={columns}
              rows={chains}
              rowKey={(chain) => String(chain.headSessionId)}
              row={(chain) =>
                mode === "advanced"
                  ? { href: chainHref(chain), says: "Click to see its tree and statement" }
                  : { href: live, says: "Click to open Live, where it can be ended" }
              }
              sort={null}
              selected={mode === "advanced" && chosen ? String(chosen.headSessionId) : null}
            />
          )}
        </section>
        {/* The chosen chain's tree is Advanced; Simple has the sessions and the chart (ADR 0058). */}
        <section id="sq-tree-card" className="cn-card advanced-only" aria-labelledby="sq-tree" tabIndex={-1}>
          <header>
            <h2 id="sq-tree">{chosen ? `Session ${chosen.headSessionId}` : "Blocking tree"}</h2>
            <HelpTip label="Blocking tree">
              The sessions the chosen head blocker holds up, with what they wait for and how long, and the statement it
              runs. Ending it releases them; Live has the statement to do that.
            </HelpTip>
          </header>
          {gone ? (
            <p className="cn-empty">
              Session {asked} no longer heads a chain in the latest live read.
              {chains[0] && (
                <>
                  {" "}
                  <Link to={chainHref(chains[0])}>Show session {chains[0].headSessionId}</Link>
                </>
              )}
            </p>
          ) : !chosen ? (
            <p className="cn-empty">Nothing is blocked.</p>
          ) : (
            <div className="sq-pad">
              <ul className="sq-tree mono">
                <li className="sq-tree-root">
                  {chosen.headSessionId} · {chosen.database ?? "?"} · blocking {timeWords(chosen.waitSeconds)}
                </li>
                {chosen.blocked.map((one) => (
                  <li key={one.sessionId}>
                    {one.sessionId}{" "}
                    <span className="sq-muted">
                      {one.waitType ?? ""} · {waitClock(one.waitSeconds)}
                    </span>
                  </li>
                ))}
                {chosen.blockedCount > chosen.blocked.length && (
                  <li className="sq-muted">+{chosen.blockedCount - chosen.blocked.length} more further down</li>
                )}
              </ul>
              <dl className="cn-kv">
                <div>
                  <dt>Login</dt>
                  <dd>{chosen.login ?? "—"}</dd>
                </div>
                <div>
                  <dt>Host</dt>
                  <dd>{chosen.host ?? "—"}</dd>
                </div>
                <div>
                  <dt>Blocked sessions</dt>
                  <dd>{chosen.blockedCount}</dd>
                </div>
              </dl>
              <h3 className="cn-section">Current SQL text</h3>
              <pre className="cn-code">
                <SensitiveText value={chosen.statement}>
                  {chosen.statement ?? "The statement was not captured."}
                </SensitiveText>
              </pre>
            </div>
          )}
        </section>
      </div>

      <section id="sq-blocked-range-card" className="cn-card" aria-labelledby="sq-blocked-range" tabIndex={-1}>
        <header>
          <h2 id="sq-blocked-range">Blocked over the range</h2>
          <HelpTip label="Blocked over the range">
            How many sessions were blocked at each step of the top bar&apos;s range. A moment opens Live as it was then,
            with the sessions and who blocked whom.
          </HelpTip>
        </header>
        <div className="sq-chart">
          <TimeChart
            title="Blocked sessions"
            format={(value) => String(Math.round(value))}
            height={170}
            tallest={320}
            series={[
              seriesOver(
                "Blocked sessions",
                "var(--error-fg)",
                overview.blocking.blockedLine,
                { from: overview.from, to: overview.to },
                true,
              ),
            ]}
            moment={(moment) => ({
              href: liveAtHref(engine, server, moment.at, params),
              says: "Click to see the sessions at that moment",
            })}
          />
        </div>
      </section>
    </>
  );
}
