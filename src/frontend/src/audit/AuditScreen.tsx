import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router";

import { api } from "../api/client";
import type { AuditCheck, AuditRecord } from "../api/types";
import { useAssistantPage } from "../assistant";
import { formatClockTime } from "../metrics/metricFormat";
import { useIsAdmin } from "../session/useIsAdmin";
import { HelpTip } from "../ui/HelpTip";
import { ScreenBar } from "../ui/ScreenBar";
import { ScreenHead } from "../ui/ScreenHead";
import { auditAssistant } from "./AuditScreen.assistant";
import { noFilters, useAuditTrail, type AuditFilters } from "./useAuditTrail";
import "./audit.css";

/** The filter fields, as the person types them. */
const fields: [keyof AuditFilters, string, string][] = [
  ["actor", "Actor", "enduser.id, such as ana.k"],
  ["action", "Action", "audit.role.* or audit.signin"],
  ["target", "Target", "contains, such as marko"],
  ["service", "Service", "service.name, such as vpower"],
];

/**
 * The audit trail (VEY-100, ADR 0041): what services record about who did what, kept apart from the logs for a
 * year, unchanged, and readable only by Admins and the people they let read it. Filters apply on the server; a record
 * opens whole with its hashes and its trace; the export gives the filter's records as CSV. Every read is recorded in
 * the trail itself.
 *
 * @returns The screen.
 */
export function AuditScreen() {
  const [draft, setDraft] = useState<AuditFilters>(noFilters);
  const [filters, setFilters] = useState<AuditFilters>(noFilters);
  const [opened, setOpened] = useState<number | null>(null);
  const trail = useAuditTrail(filters);
  const now = new Date();

  useAssistantPage(auditAssistant, trail.check, null);

  // Admins check the chain now; its badge then says what the check found.
  const admin = useIsAdmin();
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);

  function checkNow() {
    setChecking(true);
    setCheckError(null);
    api
      .checkAudit()
      .then(trail.setCheck, (failure: unknown) =>
        setCheckError(failure instanceof Error ? failure.message : String(failure)),
      )
      .finally(() => setChecking(false));
  }

  function apply(event: FormEvent) {
    event.preventDefault();
    setOpened(null);
    setFilters({ ...draft });
  }

  return (
    <main className="audit">
      <ScreenBar trail={[{ label: "Audit trail" }]} />
      <ScreenHead
        title="Audit trail"
        beside={
          <>
            <ChainBadge check={trail.check} error={checkError} />
            <HelpTip label="The audit trail">
              Records whose event.name starts with audit., which services send about who did what. They are kept apart
              from the logs for a year, never changed or deleted, and only Admins and the people they let read them see
              this screen. Every list, record, and export you open here is recorded in the trail too.
            </HelpTip>
          </>
        }
        sentence="Who did what, kept a year, unchanged. Reading it is recorded too."
        actions={
          <>
            {admin && (
              <button type="button" className="audit-button" onClick={checkNow} disabled={checking}>
                {checking ? "Checking…" : "Check now"}
              </button>
            )}
            <a className="audit-button" href={api.auditExportUrl(trail.params)} download>
              Export CSV
            </a>
          </>
        }
      />

      {/* The filters, the records, and older ones in one card, as every list in Veyra (VEY-241). */}
      <section className="audit-card" aria-labelledby="audit-records">
        <header>
          <h2 id="audit-records">Records</h2>
          {trail.check && (
            <span className="audit-meta">
              {trail.check.records.toLocaleString("en")} records · checked {formatClockTime(trail.check.at, now)}
            </span>
          )}
        </header>
        <form className="audit-filters" onSubmit={apply} aria-label="Filters" data-assistant-part="filters">
          {fields.map(([key, label, hint]) => (
            <label key={key}>
              {label}
              <input
                value={draft[key]}
                placeholder={hint}
                onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
              />
            </label>
          ))}
          <div className="audit-actions">
            <button type="submit" className="audit-button primary">
              Apply
            </button>
          </div>
        </form>

        {trail.error && (
          <p className="audit-error" role="alert">
            Could not read the audit trail: {trail.error}
          </p>
        )}
        {trail.records === null ? (
          <p>Reading the audit trail…</p>
        ) : trail.records.length === 0 ? (
          <p className="audit-empty">
            No audit record matches in this range. Services send them as log records whose event.name starts with
            audit.; see the guide on the audit trail.
          </p>
        ) : (
          <table className="audit-table" data-assistant-part="records">
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Actor</th>
                <th scope="col">Action</th>
                <th scope="col">Target</th>
                <th scope="col">Outcome</th>
                <th scope="col">Service</th>
              </tr>
            </thead>
            <tbody>
              {trail.records.map((record) => (
                <RecordRow
                  key={record.sequence}
                  record={record}
                  now={now}
                  opened={opened === record.sequence}
                  onOpen={() => setOpened(opened === record.sequence ? null : record.sequence)}
                />
              ))}
            </tbody>
          </table>
        )}
        {trail.more && (
          <button type="button" className="audit-button" onClick={trail.loadMore}>
            Load older records
          </button>
        )}
      </section>
    </main>
  );
}

/** One record: a row that opens the record whole below it. */
function RecordRow({
  record,
  now,
  opened,
  onOpen,
}: {
  record: AuditRecord;
  now: Date;
  opened: boolean;
  onOpen: () => void;
}) {
  const own = record.service === "veyra";

  return (
    <>
      <tr className={own ? "audit-own" : undefined}>
        <td data-label="Time">
          <button type="button" className="audit-open" aria-expanded={opened} onClick={onOpen}>
            {formatClockTime(record.time, now)}
          </button>
        </td>
        <td data-label="Actor">{record.actor ?? "—"}</td>
        <td data-label="Action">
          <code className={tone(record.action)}>{record.action}</code>
        </td>
        <td data-label="Target">{record.target ?? "—"}</td>
        <td data-label="Outcome" className={record.outcome === "failure" ? "audit-failure" : "audit-success"}>
          {record.outcome ?? "—"}
        </td>
        <td data-label="Service">{own ? "Veyra" : record.service}</td>
      </tr>
      {opened && (
        <tr className="audit-detail-row">
          <td colSpan={6}>
            <RecordDetail sequence={record.sequence} />
          </td>
        </tr>
      )}
    </>
  );
}

/** One record whole: its text, every attribute, its trace, and its place in the chain. */
function RecordDetail({ sequence }: { sequence: number }) {
  const [record, setRecord] = useState<AuditRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    api.auditRecord(sequence, controller.signal).then(setRecord, (failure: unknown) => {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : String(failure));
      }
    });

    return () => controller.abort();
  }, [sequence]);

  if (error) {
    return <p role="alert">Could not read the record: {error}</p>;
  }

  if (!record) {
    return <p>Reading the record…</p>;
  }

  return (
    <div className="audit-detail">
      <p className="audit-body">{record.body}</p>
      <dl>
        {Object.entries(record.attributes)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        {record.environment && (
          <div>
            <dt>Environment</dt>
            <dd>{record.environment}</dd>
          </div>
        )}
        <div>
          <dt>Record</dt>
          <dd>
            {record.sequence}, chained {new Date(record.chainedAt).toISOString()}
          </dd>
        </div>
        <div>
          <dt>Hash</dt>
          <dd>
            <code>{record.hash}</code>
          </dd>
        </div>
        <div>
          <dt>Previous hash</dt>
          <dd>
            <code>{record.previousHash}</code>
          </dd>
        </div>
      </dl>
      {record.traceId && (
        <Link className="audit-button" to={`/traces/${record.traceId}`}>
          Open its trace
        </Link>
      )}
    </div>
  );
}

/**
 * Whether the chain holds, as a badge beside the title (VEY-241): intact, broken at a record, or not checked yet, with
 * how it is checked and the latest hash in its help.
 */
function ChainBadge({ check, error }: { check: AuditCheck | null; error: string | null }) {
  const state = check === null ? "unchecked" : check.intact ? "intact" : "broken";

  return (
    <section className={`audit-chain ${state}`} aria-label="Chain" data-assistant-part="chain">
      <b>
        {state === "unchecked"
          ? "Not checked yet"
          : state === "intact"
            ? "Chain intact"
            : `Chain broken at record ${check?.firstBad ?? "?"}`}
      </b>
      <HelpTip label="The chain">
        Each record carries a SHA-256 hash of the record before it and its own content. Every night Veyra recomputes the
        chain from its start: a record changed, removed, or inserted afterwards breaks it. Copy the latest hash
        somewhere else now and then to rule out a rewrite of the whole chain.
        {check?.lastSequence !== null && check?.lastSequence !== undefined && (
          <>
            {" "}
            The latest is record {check.lastSequence}, hash {check.lastHash}.
          </>
        )}
      </HelpTip>
      {error && <small role="alert">Could not check: {error}</small>}
    </section>
  );
}

/** The colour of an action: rights and deletions stand out. */
function tone(action: string): string | undefined {
  if (/(deleted|login_as|revoked)/.test(action)) {
    return "audit-action-strong";
  }

  return /(role|reader|granted)/.test(action) ? "audit-action-notable" : undefined;
}
