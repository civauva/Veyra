import { useEffect, useState } from "react";
import { Link } from "react-router";

import { api } from "../api/client";
import type { LogRule, LogRuleList } from "../api/types";
import { useMayEdit } from "../session/useMayEdit";
import { HelpTip } from "../ui/HelpTip";
import { DataTable, type TableColumn } from "../ui/instruments";
import { comparisonWords, formatLines, setLogRules } from "./logRules";
import { rulePath } from "./rulePath";
import "./logRulesCard.css";

/** Props for {@link LogRulesCard}. */
export interface LogRulesCardProps {
  /** The look's classes for a card, such as `cn-card` in Console or `glass` elsewhere. */
  className: string;
}

/**
 * The rules people wrote on their own log queries (ADR 0060 section 5), beside the built-in rules on the Alerts
 * screen: each with what it counts, its level, and whether its alert is open, a broken or switched-off rule said so.
 * A row opens the rule; Editors start a new one here or from a query in Explore. The server keeps the list to the
 * services and hosts the person's teams see (ADR 0047). Reading the list also words the rules' alerts everywhere.
 *
 * @param props - The look's card classes.
 */
export function LogRulesCard({ className }: LogRulesCardProps) {
  const mayEdit = useMayEdit("alerts");
  const [list, setList] = useState<LogRuleList | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    api
      .logRules(controller.signal)
      .then((answer) => {
        setLogRules(answer.rules);
        setList(answer);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFailed(true);
        }
      });

    return () => controller.abort();
  }, []);

  const columns: TableColumn<LogRule>[] = [
    {
      key: "name",
      title: "Rule",
      main: true,
      cell: (rule) => (
        <span className="lrc-name" title={rule.query}>
          {rule.name}
          {rule.broken && <span className="lrc-tag bad">query broken</span>}
          {!rule.enabled && <span className="lrc-tag">off</span>}
        </span>
      ),
    },
    {
      key: "counts",
      title: "Alerts when",
      priority: 2,
      cell: (rule) => `${comparisonWords(rule)} ${formatLines(rule.threshold)} in ${rule.windowMinutes} min`,
    },
    {
      key: "on",
      title: "On",
      priority: 3,
      cell: (rule) => `${rule.subjectKind} ${rule.subjectName}`,
    },
    {
      key: "level",
      title: "Level",
      cell: (rule) => <span className={`lrc-level ${rule.severity}`}>{rule.severity}</span>,
    },
    {
      key: "state",
      title: "Now",
      align: "end",
      cell: (rule) =>
        rule.open ? (
          <span className={`lrc-tag ${rule.open.toLowerCase()}`}>{rule.open.toLowerCase()} open</span>
        ) : (
          <span className="lrc-quiet">{rule.enabled && !rule.broken ? "quiet" : "not checked"}</span>
        ),
    },
  ];

  return (
    <section id="your-rules" className={`${className} lrc advanced-only`} aria-labelledby="lrc-title">
      <header>
        <h2 id="lrc-title">Your rules</h2>
        <HelpTip label="Your rules">
          Rules your team wrote on log queries: Veyra counts the lines each query matches as they are written and alerts
          when a window holds more or fewer than the rule says. Their alerts say what they mean and how to fix them in
          your words. A row opens the rule and its preview.
        </HelpTip>
        {list && (
          <span className="lrc-count">
            {list.rules.length} of {list.limit}
          </span>
        )}
        {mayEdit && (
          <Link className="button small primary lrc-new" to="/alerts/log-rules/new">
            New rule
          </Link>
        )}
      </header>
      {failed && <p className="lrc-fine">Could not read the rules.</p>}
      {list && (
        <DataTable
          label="Your rules"
          columns={columns.map((column) => ({ ...column, sortable: false }))}
          rows={list.rules}
          rowKey={(rule) => rule.id}
          row={(rule) => ({ href: rulePath(rule.rule), says: "Click to open the rule and its preview" })}
          sort={null}
          empty={
            <span className="lrc-fine">
              No rule yet. In Explore, type a query and choose Alert on this query
              {mayEdit ? ", or start one with New rule." : "."}
            </span>
          }
        />
      )}
    </section>
  );
}
