using Microsoft.Extensions.Options;
using Veyra.Core.Activity;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Metrics;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Core.Traces;
using Veyra.Query.Incidents.Api;
using Veyra.Query.Sensitive;

namespace Veyra.Query.Incidents;

/// <summary>
/// Gathers what surrounds an incident (ADR 0026): the path that failed and its exception, the moments of other
/// signals, charts of the affected blocks, their warnings, and the components around them. The incident itself comes
/// from the Alerting module through <see cref="IIncidentReader"/>.
/// </summary>
/// <remarks>
/// Every read is bounded by the incident's window and its affected blocks, so the context stays within the speed
/// budgets of ADR 0015 however much telemetry is kept. Traces are read a few at a time: at most
/// <see cref="TracesRead"/> failing traces are opened to find one whose cause has an exception.
/// </remarks>
/// <param name="incidents">The incidents.</param>
/// <param name="traces">The stored traces.</param>
/// <param name="logs">The stored logs.</param>
/// <param name="metrics">The stored metrics.</param>
/// <param name="activity">The database servers' records, for job steps, settings, and deadlocks.</param>
/// <param name="jobs">The job runs, for a failed job's run (ADR 0027).</param>
/// <param name="alerts">The alerts, for the health of the components.</param>
/// <param name="relations">Which blocks run on which hosts, and when blocks last sent.</param>
/// <param name="options">The Query settings with how long a block may stay quiet.</param>
/// <param name="clock">The clock that decides what now is.</param>
internal sealed class IncidentContextBuilder(
    IIncidentReader incidents,
    ITraceSearch traces,
    ILogSearch logs,
    IMetricSearch metrics,
    IDatabaseActivitySearch activity,
    IJobRuns jobs,
    IAlertStates alerts,
    BlockRelations relations,
    IOptionsMonitor<QueryOptions> options,
    TimeProvider clock)
{
    /// <summary>The most failing traces opened to find one whose cause has an exception.</summary>
    public const int TracesRead = 3;

    // A job's failed run may have started well before its alert opened, as long jobs do.
    private static readonly TimeSpan _jobsBefore = TimeSpan.FromDays(1);

    // Enough error records to find a stack trace of the most frequent message among them.
    private const int _errorRecords = 200;

    private readonly IncidentCharts _charts = new(metrics, logs);
    private readonly IncidentSignals _signals = new(activity, logs);
    private readonly IncidentLogs _logs = new(logs);

    /// <summary>Gathers the context of one incident.</summary>
    /// <param name="id">The incident's ID.</param>
    /// <param name="access">
    /// The person's access (ADR 0047): the environments and blocks they see, and what their teams hide, which is
    /// masked.
    /// </param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>
    /// The context, or <see langword="null"/> when there is no incident with this ID, or it is of an environment the
    /// person does not see.
    /// </returns>
    public async Task<IncidentContextResponse?> BuildAsync(
        Guid id,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(access);

        var scope = access.Scope;

        if (await incidents.GetAsync(id, cancellationToken) is not { } incident || !scope.Sees(incident.Environment))
        {
            return null;
        }

        // Only the alerts about blocks the person sees (ADR 0047); an incident with none of them is, for them, not
        // there.
        if (scope.Blocks is not null)
        {
            incident = incident with
            {
                Alerts = [.. incident.Alerts.Where(alert =>
                    scope.SeesBlock(alert.Subject.Kind, alert.Environment, alert.Subject.Name))],
            };

            if (incident.Alerts.Count == 0)
            {
                return null;
            }
        }

        var now = clock.GetUtcNow();
        var window = IncidentWindow.Of(incident, now);
        var affected = IncidentComponents.Affected(incident);
        var environment = incident.Environment;

        // The parts read different stores and need nothing of each other, so they are read side by side.
        var path = PathAsync(incident, affected, window, access, cancellationToken);
        var signals = _signals.ReadAsync(affected, environment, window, cancellationToken);
        var charts = _charts.ReadAsync(affected, environment, window, cancellationToken);
        var records = _logs.ReadAsync(affected, environment, window, cancellationToken);
        var components = ComponentsAsync(incident, now, cancellationToken);

        await Task.WhenAll(path, signals, charts, records, components);

        var (executionPath, exception) = await path;

        return IncidentMasks.Hide(
            new IncidentContextResponse(
                window.From,
                window.To,
                executionPath,
                exception,
                await signals,
                await charts,
                await records,
                IncidentComponents.Seen(await components, environment, scope)),
            access);
    }

    // A service's failing trace first; a failed job run when no trace says more; the logs for the exception last.
    private async Task<(ExecutionPathResponse? Path, ObservedExceptionResponse? Exception)> PathAsync(
        IncidentState incident,
        IReadOnlyList<AlertSubject> affected,
        IncidentWindow window,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        var services = affected
            .Where(block => block.Kind == AlertBlockKind.Service)
            .Select(block => block.Name)
            .ToList();
        var environments = incident.Environment is { } environment ? new[] { environment } : null;

        ExecutionPathResponse? path = null;
        ObservedExceptionResponse? exception = null;

        if (services.Count > 0)
        {
            (path, exception) = await TraceAsync(services, environments, window, access, cancellationToken);
        }

        if (path is null)
        {
            // A failed SQL Agent job (ADR 0018) or a failed traced job (ADR 0059).
            foreach (var job in incident.Alerts.Select(IncidentPaths.JobOf).OfType<JobKey>())
            {
                if (await JobAsync(job, window, cancellationToken) is { } run)
                {
                    path = run;

                    break;
                }
            }
        }

        if (exception is null && services.Count > 0)
        {
            exception = await LogExceptionAsync(services, environments, window, cancellationToken);
        }

        return (path, exception);
    }

    // The latest failed run of an alert's job, from the job runs (ADR 0027). A traced job's run keeps its own steps. A
    // SQL Agent job's steps come from the job history, and a run kept before the job runs existed is found in the
    // history alone, as before.
    private async Task<ExecutionPathResponse?> JobAsync(
        JobKey job,
        IncidentWindow window,
        CancellationToken cancellationToken)
    {
        if (job.Source == JobSource.Trace)
        {
            var traced = await jobs.ListRunsAsync(
                job,
                window.From - _jobsBefore,
                window.To,
                failedOnly: true,
                limit: 1,
                cancellationToken);

            return traced is [var failed, ..] ? IncidentPaths.JobRun(failed, []) : null;
        }

        var name = job.Name;
        var readingRuns = jobs.ListRunsAsync(
            job,
            window.From - _jobsBefore,
            window.To,
            failedOnly: true,
            limit: 1,
            cancellationToken);
        var readingRecords = activity.ListRecordsMatchingAsync(
            job.Block.Name,
            IncidentPaths.JobKind,
            window.From - _jobsBefore,
            window.To,
            new ActivityAttributeMatch("job_name", [name], []),
            _errorRecords,
            cancellationToken);

        await Task.WhenAll(readingRuns, readingRecords);

        var records = await readingRecords;

        return await readingRuns is [var run, ..]
            ? IncidentPaths.JobRun(run, records)
            : IncidentPaths.Job(name, records, window.To);
    }

    // The newest failing traces of the affected services; the first whose cause has an exception wins, or else the
    // newest one that could be read.
    private async Task<(ExecutionPathResponse? Path, ObservedExceptionResponse? Exception)> TraceAsync(
        IReadOnlyList<string> services,
        IReadOnlyList<string>? environments,
        IncidentWindow window,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        var scope = access.Scope;
        var failing = await traces.ListAsync(
            new TraceQuery(
                window.From,
                window.To,
                Services: services,
                Environments: environments,
                FailedOnly: true,
                Limit: TracesRead),
            cancellationToken);

        (string TraceId, IReadOnlyList<Span> Spans, ObservedExceptionResponse? Exception)? chosen = null;

        foreach (var trace in failing.Items)
        {
            // Only the spans of the blocks the person sees, as the trace itself shows them (ADR 0047).
            var spans = (await traces.GetTraceAsync(trace.TraceId, trace.Start, cancellationToken))
                .Where(span => scope.SeesBlock(AlertBlockKind.Service, span.Environment, span.ServiceName)
                    || (span.HostName is not null
                        && scope.SeesBlock(AlertBlockKind.Host, span.Environment, span.HostName)))
                .ToList();

            if (spans.Count == 0)
            {
                continue;
            }

            var found = IncidentPaths.TraceException(trace.TraceId, spans);
            chosen ??= (trace.TraceId, spans, found);

            if (found is { Type: not null } or { StackTrace: not null })
            {
                chosen = (trace.TraceId, spans, found);

                break;
            }
        }

        if (chosen is not { } best)
        {
            return (null, null);
        }

        // A database span named after its statement is named otherwise when the person's teams hide SQL text.
        return (
            IncidentPaths.Trace(best.TraceId, [.. best.Spans.Select(span => TraceMasks.Named(span, access))]),
            best.Exception);
    }

    private async Task<ObservedExceptionResponse?> LogExceptionAsync(
        IReadOnlyList<string> services,
        IReadOnlyList<string>? environments,
        IncidentWindow window,
        CancellationToken cancellationToken)
    {
        var errors = new LogQuery(
            From: window.From,
            To: window.To,
            MinimumSeverity: LogSeverity.Error,
            Services: services,
            Text: null,
            TraceId: null,
            Limit: _errorRecords,
            After: null,
            Environments: environments);

        var groups = await logs.GroupMessagesAsync(errors, 1, cancellationToken);

        if (groups.Count == 0)
        {
            return null;
        }

        var records = await logs.SearchAsync(errors, cancellationToken);

        return IncidentPaths.LogException(groups[0].Message, [.. records.Items.Select(stored => stored.Record)]);
    }

    private async Task<IReadOnlyList<IncidentComponentResponse>> ComponentsAsync(
        IncidentState incident,
        DateTimeOffset now,
        CancellationToken cancellationToken)
    {
        var links = await relations.ListLinksAsync(cancellationToken);
        var seen = await relations.ListBlocksAsync(cancellationToken);
        var current = await alerts.ListAsync(now, cancellationToken);

        return IncidentComponents.Of(incident, links, current, seen, options.CurrentValue, now);
    }
}
