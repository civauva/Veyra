using Microsoft.AspNetCore.Mvc;
using Veyra.Core.LogQueries;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;

namespace Veyra.Query.Logs;

/// <summary>
/// Builds the storage query of a logs request from its parameters and its <c>q</c>, the same way for every logs
/// endpoint (ADR 0024).
/// </summary>
internal static class LogRequests
{
    /// <summary>Checks the filters and builds the query. Page size, cursor, and order are set by the caller.</summary>
    /// <param name="filters">The filters as the query string gave them.</param>
    /// <param name="from">The start of the window.</param>
    /// <param name="to">The end of the window.</param>
    /// <param name="access">
    /// The person's access (ADR 0047): the query keeps to their scope, and searches through what their teams hide are
    /// refused.
    /// </param>
    /// <param name="query">The query, when the filters are good.</param>
    /// <returns>The problem with the filters; <see langword="null"/> when they are good.</returns>
    public static LogFilterProblem? TryBuild(
        LogFilterParameters filters,
        DateTimeOffset from,
        DateTimeOffset to,
        CallerAccess access,
        out LogQuery? query)
    {
        ArgumentNullException.ThrowIfNull(filters);
        ArgumentNullException.ThrowIfNull(access);

        var scope = access.Scope;

        query = null;

        if (!TryParseAttributes(filters.Attribute, out var attributes))
        {
            return new LogFilterProblem("Each attribute filter must be written key:value, with a non-empty key.");
        }

        var parse = LogQueryParser.Parse(filters.Q);

        if (parse.Error is { } error)
        {
            return new LogFilterProblem(error.Message, error.Position, error.Expected);
        }

        var given = new LogQuery(
            from,
            to,
            filters.Severity,
            filters.Service,
            filters.Text,
            filters.TraceId,
            1,
            null,
            filters.Environment,
            attributes,
            string.IsNullOrWhiteSpace(filters.SpanId) ? null : filters.SpanId.Trim(),
            Hosts: filters.Host is { Length: > 0 } hosts ? hosts : null,
            Levels: filters.Level is { Length: > 0 } levels ? levels : null);

        query = LogQueryFilters.Apply(given, parse);

        if (Sensitive(query, access) is { } refused)
        {
            query = null;

            return refused;
        }

        // An environment outside the person's scope, as a parameter or an env: term, is not found (ADR 0047).
        if (!scope.Allows(query.Environments))
        {
            query = null;

            return LogFilterProblem.OutOfScope;
        }

        query = query with { Environments = scope.Narrow(query.Environments), Blocks = scope.Blocks };

        // The Simple view leaves out the agent's own lines (ADR 0032), unless the search names the agent itself.
        if (filters.Simple && query.Services?.Contains(AgentTelemetry.Service, StringComparer.Ordinal) != true)
        {
            query = query with { ExcludedServices = [AgentTelemetry.Service] };
        }

        return null;
    }

    /// <summary>
    /// Refuses a search through what the person's teams hide (ADR 0047): words or phrases of the message when bodies
    /// are hidden, a statement's text when SQL text is, and stack terms or attributes that are not identity keys when
    /// request details are. Otherwise the counts and the records found would tell what the hidden values hold.
    /// </summary>
    /// <param name="query">The query with every filter.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The problem, or <see langword="null"/> when the search may run.</returns>
    internal static LogFilterProblem? Sensitive(LogQuery query, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(query);
        ArgumentNullException.ThrowIfNull(access);

        // Terms under OR or NOT probe hidden values as well as plain ones do (ADR 0060).
        var conditions = query.Condition?.Terms().ToList() ?? [];

        if (!access.ShowLogBodies
            && (!string.IsNullOrWhiteSpace(query.Text)
                || query.Phrases is { Count: > 0 }
                || conditions.Any(term => term.Field == LogQueryField.Text)))
        {
            return new LogFilterProblem(SensitiveData.BodiesProblem);
        }

        if (!access.ShowRequestDetails
            && (query.Stack is { Count: > 0 } || conditions.Any(term => term.Field == LogQueryField.Stack)))
        {
            return new LogFilterProblem(SensitiveData.DetailsProblem);
        }

        var keys = (query.Attributes?.Keys ?? [])
            .Concat(conditions.Where(term => term.Field == LogQueryField.Attribute).Select(term => term.Key!));

        return SensitiveData.FilterProblem(
            keys,
            access.ShowSqlText,
            access.ShowRequestDetails) is { } title
            ? new LogFilterProblem(title)
            : null;
    }

    /// <summary>
    /// Answers a problem with the filters, as <c>400</c> or <c>404</c>, with the place and the expectation of a query
    /// that does not parse as the members <c>position</c> and <c>expected</c>, so the bar can underline it.
    /// </summary>
    /// <param name="controller">The controller that answers.</param>
    /// <param name="problem">The problem.</param>
    /// <returns>The problem response.</returns>
    public static ObjectResult Problem(ControllerBase controller, LogFilterProblem problem)
    {
        ArgumentNullException.ThrowIfNull(controller);
        ArgumentNullException.ThrowIfNull(problem);

        var details = controller.ProblemDetailsFactory.CreateProblemDetails(
            controller.HttpContext,
            problem.Status,
            problem.Title);

        if (problem.Position is { } position)
        {
            details.Extensions["position"] = position;
            details.Extensions["expected"] = problem.Expected;
        }

        return new ObjectResult(details) { StatusCode = problem.Status };
    }

    /// <summary>
    /// Reads attribute filters written <c>key:value</c>. Splits at the first colon, so values may contain colons, as
    /// URLs and times do.
    /// </summary>
    /// <param name="filters">The filters as the query string gave them.</param>
    /// <param name="attributes">The pairs, or <see langword="null"/> without filters.</param>
    /// <returns><see langword="false"/> when a filter has no colon or an empty key.</returns>
    internal static bool TryParseAttributes(string[]? filters, out Dictionary<string, string>? attributes)
    {
        attributes = null;

        if (filters is not { Length: > 0 })
        {
            return true;
        }

        attributes = new Dictionary<string, string>(StringComparer.Ordinal);

        foreach (var filter in filters)
        {
            var separator = filter.IndexOf(':', StringComparison.Ordinal);

            if (separator < 1)
            {
                return false;
            }

            attributes[filter[..separator]] = filter[(separator + 1)..];
        }

        return true;
    }
}
