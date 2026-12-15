using OpenTelemetry.Proto.Collector.Logs.V1;
using Veyra.Core.Activity;
using Veyra.Core.Agents;
using Veyra.Core.Audit;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Core.Uptime;
using Veyra.Ingestion.Activity;
using Veyra.Ingestion.Flow;
using Veyra.Ingestion.Keeping;
using Veyra.Ingestion.Otlp;

namespace Veyra.Ingestion.Pipeline;

/// <summary>
/// The part of ingestion that both OTLP transports share: map the request, apply the key's environment limit, and
/// queue the result. Rows of Veyra's own agent queries go to the database activity queue (ADR 0020), the answers of
/// connection probes go to the Agents module (ADR 0028), Windows service events to the Uptime module (ADR 0049), and
/// audit records to the audit trail only (ADR 0041); every other record is a log record.
/// </summary>
/// <remarks>
/// Those destinations are not open to every key (VEY-247). A browser key (ADR 0038) is published in a web page, so
/// anyone can send with it: it may send neither audit records nor the agents' records, which would forge the audit
/// trail, a server's activity, or a service's state. A probe's answer only comes from an agent's key. Such records are
/// refused, counted on the Data flow screen, and told to the sender as rejected.
/// </remarks>
/// <param name="queue">The bounded queue to the log writer.</param>
/// <param name="activity">The bounded queue to the database activity writer.</param>
/// <param name="audit">The bounded queue to the audit trail.</param>
/// <param name="probes">Takes the probes' answers; it refuses them when its own bounded queue is full.</param>
/// <param name="clock">The clock for records that carry no time.</param>
/// <param name="flow">Counts what the queue accepted or refused, by sender (ADR 0045).</param>
/// <param name="serviceEvents">
/// Takes the Service Control Manager events of the Windows service checks; without the Uptime module they are dropped.
/// </param>
/// <param name="dropRules">
/// The drop rules (ADR 0060 section 7): log lines below the key's minimum level, then lines a rule matches, are dropped
/// before the queue and counted in the data flow. Without them only the key's minimum level drops lines.
/// </param>
internal sealed class LogPipeline(
    LogQueue queue,
    ActivityQueue activity,
    AuditQueue audit,
    IAgentProbeReports probes,
    TimeProvider clock,
    IngestionFlow? flow = null,
    IServiceEventReports? serviceEvents = null,
    LogDropRuleStore? dropRules = null)
{
    /// <summary>
    /// Accepts the records of one request from a sender whose key was already checked.
    /// </summary>
    /// <param name="request">The decoded OTLP request.</param>
    /// <param name="key">The result of checking the sender's ingestion key. It must be valid.</param>
    /// <returns>How many records were queued or refused, or that Veyra is too busy right now.</returns>
    public IngestResult Accept(ExportLogsServiceRequest request, IngestionKeyCheck key)
    {
        var records = OtlpLogMapper.Map(request, clock.GetUtcNow());
        var accepted = records;
        string? reason = null;

        if (key.AllowedEnvironments is { } allowed)
        {
            accepted = new List<LogRecord>(records.Count);
            var refused = new SortedSet<string>(StringComparer.Ordinal);

            foreach (var record in records)
            {
                if (record.Environment is not null && allowed.Contains(record.Environment))
                {
                    accepted.Add(record);
                }
                else
                {
                    refused.Add(record.Environment ?? "(none)");
                }
            }

            if (refused.Count > 0)
            {
                reason = $"This ingestion key may not send data for environment {string.Join(", ", refused)}.";
            }
        }

        var logs = new List<LogRecord>(accepted.Count);
        var rows = new List<DatabaseActivity>();
        var answers = new List<AgentProbeReport>();
        var events = new List<ServiceEventReport>();
        var audits = new List<AuditRecord>();
        var prefix = audit.Prefix;
        var forbidden = 0;

        foreach (var record in accepted)
        {
            if (!MaySend(key, record, prefix))
            {
                forbidden++;
            }
            else if (IsProbeAnswer(record))
            {
                answers.Add(new AgentProbeReport(key.KeyId, record.Attributes, record.Timestamp));
            }
            else if (IsServiceEvent(record))
            {
                events.Add(new ServiceEventReport(
                    record.Environment,
                    record.HostName,
                    record.Attributes,
                    record.Timestamp));
            }
            else if (ActivityRecordMapper.IsBookmark(record))
            {
                continue;
            }
            else if (ActivityRecordMapper.IsActivity(record))
            {
                rows.Add(ActivityRecordMapper.Map(record));
            }
            else if (AuditRecordMapper.IsAudit(record, prefix))
            {
                // Only to the audit trail: the Logs screen, its export, and its Viewers never see it (ADR 0041).
                audits.Add(AuditRecordMapper.Map(LogLimits.Apply(record)));
            }
            else
            {
                logs.Add(LogLimits.Apply(record));
            }
        }

        logs = Drop(logs, key);

        // A probe's answer comes alone in its request, from its own pipeline. Should the probes' queue be full, the
        // sender retries; an answer that arrives twice finds its probe already finished.
        foreach (var answer in answers)
        {
            if (!probes.TryAccept(answer))
            {
                return new IngestResult(0, 0, null, QueueFull: true);
            }
        }

        // Service events come from their own pipeline too. The checks keep an event once, so a retry adds nothing.
        if (events.Count > 0 && serviceEvents is not null && !serviceEvents.TryAccept(events))
        {
            return new IngestResult(0, 0, null, QueueFull: true);
        }

        // The agent sends its rows in requests of their own, apart from log records. Should one request hold both and
        // the log queue be full, the sender retries it whole, and the store keeps a session of a read only once.
        if (!activity.TryEnqueue(rows))
        {
            return new IngestResult(0, 0, null, QueueFull: true);
        }

        if (!queue.TryEnqueue(logs))
        {
            flow?.Refused(IngestSignal.Logs, key, logs, Origin);

            return new IngestResult(0, 0, null, QueueFull: true);
        }

        flow?.Accepted(IngestSignal.Logs, key, logs, Origin);
        flow?.Forbidden(forbidden);

        // Last, so a request the sender retries because the audit queue was full stores its audit records once; its
        // log records may then be stored twice, which a log tolerates and an audit trail should not.
        if (!audit.TryEnqueue(audits))
        {
            return new IngestResult(0, 0, null, QueueFull: true);
        }

        if (forbidden > 0)
        {
            var refusal = key.FromBrowser
                ? "A browser key may not send audit records or the records of Veyra's agents."
                : "Only the key of a Veyra agent may send a probe's answer.";

            reason = reason is null ? refusal : $"{reason} {refusal}";
        }

        return new IngestResult(
            accepted.Count - forbidden,
            records.Count - accepted.Count + forbidden,
            reason,
            QueueFull: false);
    }

    /// <summary>
    /// Whether the key may send the record: a browser key nothing that goes elsewhere than the logs, any key but an
    /// agent's no probe's answer.
    /// </summary>
    private static bool MaySend(IngestionKeyCheck key, LogRecord record, string prefix)
    {
        if (IsProbeAnswer(record))
        {
            return key.FromAgent;
        }

        if (!key.FromBrowser)
        {
            return true;
        }

        return !IsServiceEvent(record)
            && !ActivityRecordMapper.IsBookmark(record)
            && !ActivityRecordMapper.IsActivity(record)
            && !AuditRecordMapper.IsAudit(record, prefix);
    }

    /// <summary>
    /// Drops the log lines below the key's minimum level, then those a drop rule matches, and counts each by its rule
    /// (ADR 0060 section 7). Lines without a level are kept: the minimum compares levels a sender set. A dropped line
    /// is never queued, so it costs less than a stored one.
    /// </summary>
    private List<LogRecord> Drop(List<LogRecord> logs, IngestionKeyCheck key)
    {
        var filter = dropRules?.Filter ?? LogDropFilter.None;
        var minimum = key.MinimumLevel;

        if (logs.Count == 0 || (minimum is null && filter.IsEmpty))
        {
            return logs;
        }

        var kept = new List<LogRecord>(logs.Count);
        // By rule; the empty ID stands for the key's minimum level.
        Dictionary<Guid, List<LogRecord>>? dropped = null;

        foreach (var record in logs)
        {
            var rule = Guid.Empty;
            var drop = false;

            if (minimum is { } level && record.Severity != LogSeverity.Unspecified && record.Severity < level)
            {
                drop = true;
            }
            else if (filter.Match(record) is { } matched)
            {
                rule = matched;
                drop = true;
            }

            if (!drop)
            {
                kept.Add(record);

                continue;
            }

            dropped ??= [];

            if (!dropped.TryGetValue(rule, out var lines))
            {
                lines = [];
                dropped[rule] = lines;
            }

            lines.Add(record);
        }

        if (dropped is not null)
        {
            foreach (var (rule, lines) in dropped)
            {
                flow?.DroppedByRule(key, rule == Guid.Empty ? null : rule, lines.Count);
            }
        }

        return kept;
    }

    private static (string, string?, IReadOnlyDictionary<string, string>) Origin(LogRecord record) =>
        (record.ServiceName, record.HostName, record.ResourceAttributes);

    private static bool IsServiceEvent(LogRecord record) =>
        record.Attributes.TryGetValue(ActivityRecordMapper.KindAttribute, out var kind)
        && kind == ServiceEventReport.Kind;

    private static bool IsProbeAnswer(LogRecord record) =>
        record.Attributes.TryGetValue(ActivityRecordMapper.KindAttribute, out var kind)
        && kind == AgentProbeReport.Kind;
}
