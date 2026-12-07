using System.Globalization;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using Veyra.Core.LogQueries;
using Veyra.Core.Security;
using Veyra.Core.Telemetry;
using Veyra.Query.Sensitive;

namespace Veyra.Query.Logs;

/// <summary>
/// Counts and charts log lines by fields (ADR 0060, section 8): <c>| count by Tenant</c>, <c>| p95 of Elapsed</c>,
/// or both, over the lines a query finds.
/// </summary>
/// <remarks>
/// Service, environment, level, host, and the chosen properties are counted as lines are written, so a grouping by
/// them reads the counts over any range. Any other property is read from the lines, over a day at most and within
/// <c>Query.MaxCheckedRecords</c>; past that the grouping is refused with hints, and the refusal counts towards what
/// Veyra indexes (ADR 0063).
/// </remarks>
[ApiController]
[Route("api/v1/logs/groups")]
[Authorize(Policy = AreaPolicies.LogsView)]
[LogQueryTimeout]
public sealed class LogGroupsController : ControllerBase
{
    // As the searches: the widest window one request may read.
    private static readonly TimeSpan _maxWindow = TimeSpan.FromDays(31);

    private static readonly TimeSpan _defaultWindow = TimeSpan.FromHours(1);

    private static readonly TimeSpan _hour = TimeSpan.FromHours(1);

    private readonly ILogGroups _groups;
    private readonly QueryOptions _options;
    private readonly TimeProvider _clock;
    private readonly ICallerAccess _access;
    private readonly ILogQueryCosts _costs;
    private readonly ILogIndexedProperties _indexed;
    private readonly ILogPropertyUses _uses;

    /// <summary>Creates the controller.</summary>
    /// <param name="groups">Counts the groupings.</param>
    /// <param name="options">The query settings, for <c>MaxCheckedRecords</c>.</param>
    /// <param name="clock">The clock that ends a window without an end.</param>
    /// <param name="access">The person's scope and sensitive-data switches (ADR 0047).</param>
    /// <param name="costs">Measures a grouping read from the lines.</param>
    /// <param name="indexed">The indexed properties, for the hints.</param>
    /// <param name="uses">Counts the properties groupings use (ADR 0063).</param>
    public LogGroupsController(
        ILogGroups groups,
        IOptionsMonitor<QueryOptions> options,
        TimeProvider clock,
        ICallerAccess access,
        ILogQueryCosts costs,
        ILogIndexedProperties indexed,
        ILogPropertyUses uses)
    {
        ArgumentNullException.ThrowIfNull(options);

        _groups = groups;
        _options = options.CurrentValue;
        _clock = clock;
        _access = access;
        _costs = costs;
        _indexed = indexed;
        _uses = uses;
    }

    /// <summary>
    /// Counts the lines a query finds by the fields of its stage, at most 20 groups and the rest, with a chart and, for
    /// a measure, the property's figures per group.
    /// </summary>
    /// <param name="from">Start of the time window, inclusive, in ISO 8601.</param>
    /// <param name="to">End of the time window, exclusive, in ISO 8601. Defaults to now.</param>
    /// <param name="severity">Only lines at this level or above.</param>
    /// <param name="service">Only lines of these services.</param>
    /// <param name="text">Only lines whose message holds these words.</param>
    /// <param name="traceId">Only lines of this trace.</param>
    /// <param name="spanId">Only lines of this span.</param>
    /// <param name="environment">Only lines of these environments.</param>
    /// <param name="attribute">Only lines with these attributes, each <c>key:value</c>.</param>
    /// <param name="host">Only lines from these hosts.</param>
    /// <param name="level">Only lines of these levels.</param>
    /// <param name="q">The query with its stage, such as <c>service:orders | count by Tenant</c>.</param>
    /// <param name="simple">Leave out the agent's own lines, as the Simple view does (ADR 0032).</param>
    /// <param name="cancellationToken">Cancels the counting when the client goes away.</param>
    /// <returns>The groups, the rest, and the chart.</returns>
    /// <response code="200">The grouping.</response>
    /// <response code="400">
    /// The query does not parse or has no stage, <c>position</c> and <c>expected</c> saying where; or the person's
    /// teams hide what the grouping reads.
    /// </response>
    /// <response code="422">
    /// The grouping would read too many lines, or a longer range than a day of a property not counted; <c>hints</c>
    /// say how to narrow it.
    /// </response>
    [HttpGet]
    [ProducesResponseType<LogGroupsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status422UnprocessableEntity)]
    public async Task<IActionResult> GroupAsync(
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] LogSeverity? severity,
        [FromQuery] string[]? service,
        [FromQuery] string? text,
        [FromQuery] string? traceId,
        [FromQuery] string? spanId,
        [FromQuery] string[]? environment,
        [FromQuery] string[]? attribute,
        [FromQuery] string[]? host,
        [FromQuery] LogSeverity[]? level,
        [FromQuery] string? q,
        [FromQuery] bool simple,
        CancellationToken cancellationToken)
    {
        var end = to ?? _clock.GetUtcNow();
        var start = from ?? end - _defaultWindow;

        if (start >= end || end - start > _maxWindow)
        {
            return Problem(
                title: $"The time window must be positive and at most {_maxWindow.TotalDays} days.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var filters = new LogFilterParameters(
            severity,
            service,
            text,
            traceId,
            spanId,
            environment,
            attribute,
            host,
            level,
            q,
            simple);
        var access = _access.Current;

        if (LogRequests.TryBuild(filters, start, end, access, out var query) is { } problem)
        {
            return LogRequests.Problem(this, problem);
        }

        if (LogQueryParser.Parse(q).Stage is not { } stage)
        {
            return LogRequests.Problem(
                this,
                new LogFilterProblem(
                    "Add what to count after a |, such as | count by service or | p95 of Elapsed.",
                    (q ?? string.Empty).Length,
                    "|"));
        }

        if (Hidden(stage, access) is { } hidden)
        {
            return LogRequests.Problem(this, hidden);
        }

        var request = new LogGroupRequest(query!, stage, BucketSizeFor(query!.To - query.From, stage));
        var source = await _groups.SourceAsync(request, cancellationToken);

        if (source is null)
        {
            Record(query, stage, 0, refused: true);

            return LogRefusals.Problem(this, Uncounted(query, stage));
        }

        if (source == LogGroupSource.Records
            && await RefuseAsync(query, stage, cancellationToken) is { } refused)
        {
            return refused;
        }

        var result = await _groups.GroupAsync(request, cancellationToken);

        return Ok(new LogGroupsResponse(
            result.Source == LogGroupSource.Counts ? "counts" : "records",
            (int)result.BucketSize.TotalSeconds,
            LogQueryResponses.Stage(stage),
            [.. result.Groups.Select(group => Group(group, stage))],
            result.Rest is { } rest ? Group(rest, stage) : null,
            result.Buckets,
            result.Total,
            result.MoreValues));
    }

    /// <summary>
    /// The width of the chart's buckets: about 40 a window, as the histogram's, and at least an hour for a measure over
    /// more than a day, whose counts are kept per hour.
    /// </summary>
    /// <param name="window">The window.</param>
    /// <param name="stage">The stage.</param>
    /// <returns>The width.</returns>
    internal static TimeSpan BucketSizeFor(TimeSpan window, LogQueryStage stage)
    {
        var size = LogsController.BucketSizeFor(window);

        return stage.Measure is not null && window > LogGroupRequest.MaxRecordsWindow && size < _hour ? _hour : size;
    }

    // An event type is counted as its number and written as 16 hexadecimal digits, as type: takes it (ADR 0060).
    private static LogGroupResponse Group(LogGroup group, LogQueryStage stage) => new(
        [
            .. group.Values.Select((value, index) =>
                index < stage.GroupBy.Count
                && stage.GroupBy[index].Field == LogQueryField.Type
                && long.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out var type)
                    ? LogTemplate.Hex(type)
                    : value),
        ],
        group.Records,
        group.Measure);

    /// <summary>A field counted by or measured that the person's teams hide is refused, as a term on it is.</summary>
    private static LogFilterProblem? Hidden(LogQueryStage stage, CallerAccess access)
    {
        var fields = stage.GroupBy.Concat(stage.Measure is { } measure ? [measure.Field] : []).ToList();

        if (!access.ShowLogBodies && fields.Any(field => field.Field == LogQueryField.Text))
        {
            return new LogFilterProblem(SensitiveData.BodiesProblem);
        }

        var keys = fields.Where(field => field.Field == LogQueryField.Attribute).Select(field => field.Name);

        return SensitiveData.FilterProblem(keys, access.ShowSqlText, access.ShowRequestDetails) is { } title
            ? new LogFilterProblem(title)
            : null;
    }

    /// <summary>
    /// Why a grouping is counted from neither: a property not counted, or words and property terms the counts do not
    /// keep, over more than a day.
    /// </summary>
    private LogQueryRefusal Uncounted(LogQuery query, LogQueryStage stage)
    {
        var hints = new List<string> { "Narrow the range to a day at most." };
        var chosen = _indexed.ReadyFor(query.From, query.To);

        foreach (var name in Properties(stage).Where(name => !chosen.ContainsKey(name)))
        {
            hints.Add($"An Admin can pin {name} on Settings → Logs, so Veyra counts it over any range from then on.");
        }

        if (query.Condition is not null || !string.IsNullOrWhiteSpace(query.Text))
        {
            hints.Add("Leave out words and property terms: the counts keep service, environment, level, and host.");
        }

        return new LogQueryRefusal(
            $"Veyra does not count these lines {Fields(stage)} over this range, "
                + "and reads them one by one only over a day.",
            hints,
            0,
            _options.MaxCheckedRecords,
            LogGroupRequest.MaxRecordsWindow);
    }

    /// <summary>
    /// Measures a grouping read from the lines and refuses it when it would read more than
    /// <c>Query.MaxCheckedRecords</c> of them.
    /// </summary>
    private async Task<ObjectResult?> RefuseAsync(
        LogQuery query,
        LogQueryStage stage,
        CancellationToken cancellationToken)
    {
        query = query with { IndexedProperties = _indexed.ReadyFor(query.From, query.To) };
        var cost = await _costs.MeasureAsync(query, LogQueryUse.Group, cancellationToken);
        var refusal = LogQueryBudget.Check(
            query,
            cost,
            _options.MaxCheckedRecords,
            name => _indexed.StandingOf(name, query.From, query.To));

        Record(query, stage, cost.CheckedRecords, refusal is not null);

        if (refusal is null)
        {
            return null;
        }

        var hints = refusal.Hints
            .Concat(Properties(stage).Select(name =>
                $"An Admin can pin {name} on Settings → Logs, so Veyra counts it without reading the lines."))
            .ToList();

        return LogRefusals.Problem(this, refusal with { Hints = hints });
    }

    /// <summary>The query's condition and the stage's properties count towards what Veyra indexes (ADR 0063).</summary>
    private void Record(LogQuery query, LogQueryStage stage, long checkedRecords, bool refused)
    {
        if (query.Condition is { } condition)
        {
            _uses.Record(condition, checkedRecords, refused);
        }

        if (stage.Uses() is { } uses)
        {
            _uses.Record(uses, checkedRecords, refused);
        }
    }

    private static IEnumerable<string> Properties(LogQueryStage stage) =>
        stage.GroupBy
            .Concat(stage.Measure is { } measure ? [measure.Field] : [])
            .Where(field => field.Field == LogQueryField.Attribute)
            .Select(field => field.Name)
            .Distinct(StringComparer.Ordinal);

    private static string Fields(LogQueryStage stage)
    {
        var by = stage.GroupBy.Count > 0
            ? "by " + string.Join(" and ", stage.GroupBy.Select(field => field.Name))
            : null;
        var measured = stage.Measure is { } measure
            ? $"{measure.Kind.ToString().ToLowerInvariant()} of {measure.Field.Name}"
            : null;

        return string.Join(" with ", new[] { by, measured }.OfType<string>());
    }
}
