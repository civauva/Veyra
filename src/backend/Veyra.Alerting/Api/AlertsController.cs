using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using Veyra.Alerting.Alerts;
using Veyra.Alerting.Catalog;
using Veyra.Alerting.LogRules;
using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Time;

namespace Veyra.Alerting.Api;

/// <summary>
/// Serves the alerts: the history and its counts for the Alerts screen, and the details of one alert for the alert
/// screen and the links in notifications.
/// </summary>
[ApiController]
[Route("api/v1/alerts")]
[Authorize(Policy = AreaPolicies.AlertsView)]
public sealed class AlertsController : ControllerBase
{
    private const int _defaultDays = 30;
    private const int _defaultLimit = 50;
    private const int _maxLimit = 200;

    // The longest window a chart covers, as on every other screen (ADR 0022).
    private static readonly TimeSpan _maxWindow = TimeSpan.FromDays(31);

    private readonly AlertDetailsBuilder _details;
    private readonly AlertStore _store;
    private readonly IOptionsMonitor<AlertingOptions> _options;
    private readonly TimeProvider _clock;
    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. The Alerting module builds it, so its services can stay internal.</summary>
    /// <param name="details">Builds the details.</param>
    /// <param name="store">Lists the alerts.</param>
    /// <param name="options">The Alerting settings with the length of the history.</param>
    /// <param name="clock">The clock that decides what now is.</param>
    /// <param name="access">The person's access, whose environments every answer keeps to (ADR 0047).</param>
    internal AlertsController(
        AlertDetailsBuilder details,
        AlertStore store,
        IOptionsMonitor<AlertingOptions> options,
        TimeProvider clock,
        ICallerAccess access)
    {
        _details = details;
        _store = store;
        _options = options;
        _clock = clock;
        _access = access;
    }

    /// <summary>
    /// Lists the alerts that were open at some time in the last days, newest first, a page at a time.
    /// </summary>
    /// <param name="days">How many days back, from 1 to the history kept (90 by default). Defaults to 30.</param>
    /// <param name="timeZone">The viewer's IANA time zone, whose midnight starts each day; UTC when not given.</param>
    /// <param name="state"><c>open</c>, <c>resolved</c>, or <c>all</c>, the default.</param>
    /// <param name="rule">Only alerts of these rules, for example <c>disk-filling</c>. Repeat for several.</param>
    /// <param name="severity">Only alerts whose worst level was <c>Critical</c>, <c>Warning</c>, or <c>Advice</c>.</param>
    /// <param name="environment">Only alerts of this environment.</param>
    /// <param name="kind">Only alerts about a <c>service</c>, or a <c>host</c>.</param>
    /// <param name="q">Only alerts whose service, host, or disk holds this text.</param>
    /// <param name="block">Only alerts about the block of exactly this name, as on a block's own screen.</param>
    /// <param name="part">Only alerts about exactly this part: a disk, a database, or a container's host.</param>
    /// <param name="order">
    /// <c>newest</c> first, the default, or <c>worst</c>: critical alerts first, each the oldest first.
    /// </param>
    /// <param name="limit">The most alerts on the page, 1 to 200. Defaults to 50.</param>
    /// <param name="cursor">The <c>next</c> cursor of the previous page.</param>
    /// <param name="day">
    /// Only the alerts that opened on this day of the viewer's zone, as <c>2026-11-10</c>: the day's slice of the
    /// summary's days (ADR 0058). Alerts opened before the period count on its first day, as there.
    /// </param>
    /// <param name="from">
    /// With <paramref name="to"/>, only the alerts that opened in this window, as a chart's range marks them
    /// (VEY-232); it replaces <paramref name="days"/> and cannot go with <paramref name="day"/>.
    /// </param>
    /// <param name="to">The end of the window, with <paramref name="from"/>.</param>
    /// <param name="cancellationToken">Cancels the query when the client goes away.</param>
    /// <returns>The page.</returns>
    /// <response code="200">The page.</response>
    /// <response code="400">A filter, the day, the window, the limit, or the cursor is not valid.</response>
    [HttpGet]
    [ProducesResponseType<AlertListResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> ListAsync(
        [FromQuery] int? days,
        [FromQuery] string? timeZone,
        [FromQuery] string? state,
        [FromQuery] string[]? rule,
        [FromQuery] AlertSeverity? severity,
        [FromQuery] string? environment,
        [FromQuery] string? kind,
        [FromQuery] string? q,
        [FromQuery] string? block,
        [FromQuery] string? part,
        [FromQuery] string? order,
        [FromQuery] int? limit,
        [FromQuery] string? cursor,
        [FromQuery] string? day,
        [FromQuery(Name = "from")] DateTimeOffset? from,
        [FromQuery(Name = "to")] DateTimeOffset? to,
        CancellationToken cancellationToken)
    {
        if (!ZoneOf(timeZone, out var zone))
        {
            return ZoneProblem();
        }

        var windowed = from is not null || to is not null;

        if (windowed
            && (from is not { } windowStart
                || to is not { } windowEnd
                || windowStart >= windowEnd
                || windowStart < _clock.GetUtcNow().AddDays(-_options.CurrentValue.HistoryDays)
                || !string.IsNullOrEmpty(day)))
        {
            return Problem(
                title: "Give both from and to, a positive window within the history kept, and no day with them.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if ((windowed ? from : Period(days, zone)) is not { } periodStart)
        {
            return DaysProblem();
        }

        DateOnly? picked = null;

        if (!string.IsNullOrEmpty(day))
        {
            if (!DateOnly.TryParseExact(
                    day,
                    "yyyy-MM-dd",
                    CultureInfo.InvariantCulture,
                    DateTimeStyles.None,
                    out var parsed))
            {
                return Problem(
                    title: "The day must be a date such as 2026-11-10.",
                    statusCode: StatusCodes.Status400BadRequest);
            }

            picked = parsed;
        }

        bool? open;

        switch (state?.ToLowerInvariant())
        {
            case null or "" or "all":
                open = null;
                break;
            case "open":
                open = true;
                break;
            case "resolved":
                open = false;
                break;
            default:
                return Problem(
                    title: "The state must be open, resolved, or all.",
                    statusCode: StatusCodes.Status400BadRequest);
        }

        AlertBlockKind? blockKind = null;

        if (!string.IsNullOrEmpty(kind))
        {
            if (!AlertSubject.TryParseKind(kind, out var parsed))
            {
                return Problem(
                    title: "The kind must be service, host, database, or container.",
                    statusCode: StatusCodes.Status400BadRequest);
            }

            blockKind = parsed;
        }

        if (rule?.FirstOrDefault(name => !Known(name)) is { } unknown)
        {
            return Problem(
                title: $"There is no rule named {unknown}. The rules are {string.Join(", ", AlertRules.All)}.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        bool worstFirst;

        switch (order?.ToLowerInvariant())
        {
            case null or "" or "newest":
                worstFirst = false;
                break;
            case "worst":
                worstFirst = true;
                break;
            default:
                return Problem(
                    title: "The order must be newest or worst.",
                    statusCode: StatusCodes.Status400BadRequest);
        }

        var pageSize = limit ?? _defaultLimit;

        if (pageSize is < 1 or > _maxLimit)
        {
            return Problem(
                title: $"The limit must be between 1 and {_maxLimit}.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        AlertCursor? after = null;

        if (cursor is not null && !AlertCursor.TryDecode(cursor, out after))
        {
            return Problem(title: "The cursor is not valid.", statusCode: StatusCodes.Status400BadRequest);
        }

        var now = _clock.GetUtcNow();
        DateTimeOffset? openedFrom = null;
        DateTimeOffset? openedBefore = null;

        if (picked is { } wanted)
        {
            var back = TimeZones.LocalDay(now, zone).DayNumber - wanted.DayNumber;

            // A day outside the period has no alerts of the period.
            if (back < 0 || TimeZones.LocalMidnight(now, zone, back) < periodStart)
            {
                return Ok(new AlertListResponse([], null));
            }

            var start = TimeZones.LocalMidnight(now, zone, back);

            // The period's first day also holds the alerts opened before the period, as the summary counts them.
            openedFrom = start > periodStart ? start : null;
            openedBefore = TimeZones.LocalMidnight(now, zone, back - 1);
        }

        if (windowed)
        {
            openedFrom = from;
            openedBefore = to;
        }

        var page = await _store.ListPageAsync(
            new AlertListQuery(
                From: periodStart,
                To: windowed && to is { } end ? end : now,
                Limit: pageSize,
                Open: open,
                Rules: rule,
                Severity: severity,
                Environments: _access.Current.Scope.Narrow(environment),
                Kind: blockKind,
                Block: q,
                After: after,
                Name: string.IsNullOrEmpty(block) ? null : block,
                Part: string.IsNullOrEmpty(part) ? null : part,
                WorstFirst: worstFirst,
                Blocks: _access.Current.Scope.Blocks,
                OpenedFrom: openedFrom,
                OpenedBefore: openedBefore),
            cancellationToken);

        return Ok(new AlertListResponse(page.Items.Select(AlertListItemResponse.Of).ToList(), page.Next?.Encode()));
    }

    /// <summary>
    /// Tells how each area of a database server is from its open alerts, the worst first, for its Overview tab
    /// (VEY-62, VEY-68). Areas alike keep the order asked for, the order of the tabs.
    /// </summary>
    /// <param name="block">The server's block name, such as <c>microsoft.sql_server sql-prod-01</c>.</param>
    /// <param name="area">
    /// The areas the screen shows, in the order of its tabs. Repeat for several; all of them when left out.
    /// </param>
    /// <param name="cancellationToken">Cancels the query when the client goes away.</param>
    /// <returns>Each area with its weather and its open alerts.</returns>
    /// <response code="200">The areas.</response>
    /// <response code="400">The block is missing, or an area is not one of the server's.</response>
    [HttpGet("areas")]
    [ProducesResponseType<IReadOnlyList<AreaStateResponse>>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> AreasAsync(
        [FromQuery] string? block,
        [FromQuery] string[]? area,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(block))
        {
            return Problem(title: "The block is required.", statusCode: StatusCodes.Status400BadRequest);
        }

        if (area?.FirstOrDefault(one => !RuleAreas.All.Contains(one)) is { } unknown)
        {
            return Problem(
                title: $"There is no area named {unknown}. The areas are {string.Join(", ", RuleAreas.All)}.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        var now = _clock.GetUtcNow();
        var environments = _access.Current.Scope.Narrow((string?)null);
        var open = new List<AlertListItemResponse>();
        AlertCursor? after = null;

        // Every open alert of the server, page by page, so none past a page's limit is left out of its area.
        do
        {
            var page = await _store.ListPageAsync(
                new AlertListQuery(
                    From: now,
                    To: now,
                    Limit: _maxLimit,
                    Open: true,
                    Kind: AlertBlockKind.Database,
                    Environments: environments,
                    Name: block,
                    WorstFirst: true,
                    After: after,
                    Blocks: _access.Current.Scope.Blocks),
                cancellationToken);
            open.AddRange(page.Items.Select(AlertListItemResponse.Of));
            after = page.Next;
        }
        while (after is not null);

        return Ok(RuleAreas.Rank(area is { Length: > 0 } ? area : RuleAreas.All, open));
    }

    /// <summary>
    /// Counts the alerts of the last days: open now, in all, at critical, how long they lasted, per rule, and per day.
    /// </summary>
    /// <param name="days">How many days back, from 1 to the history kept (90 by default). Defaults to 30.</param>
    /// <param name="timeZone">The viewer's IANA time zone, whose midnight starts each day; UTC when not given.</param>
    /// <param name="environment">Only alerts of this environment.</param>
    /// <param name="cancellationToken">Cancels the query when the client goes away.</param>
    /// <returns>The counts.</returns>
    /// <response code="200">The counts.</response>
    /// <response code="400">The number of days is not valid.</response>
    [HttpGet("summary")]
    [ProducesResponseType<AlertSummaryResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> SummaryAsync(
        [FromQuery] int? days,
        [FromQuery] string? timeZone,
        [FromQuery] string? environment,
        CancellationToken cancellationToken)
    {
        if (!ZoneOf(timeZone, out var zone))
        {
            return ZoneProblem();
        }

        if (Period(days, zone) is not { } from)
        {
            return DaysProblem();
        }

        var now = _clock.GetUtcNow();
        var spans = await _store.ListSpansAsync(
            from,
            now,
            _access.Current.Scope.Narrow(environment),
            _access.Current.Scope.Blocks,
            cancellationToken);

        return Ok(AlertSummaries.Summarise(spans, from, now, _options.CurrentValue, zone));
    }

    /// <summary>
    /// Lists the catalog rules with the words their alerts use and their levels (ADR 0020), so screens word alerts of
    /// rules they were not built with.
    /// </summary>
    /// <returns>The rules, in the order screens list them.</returns>
    /// <response code="200">The rules.</response>
    [HttpGet("catalog")]
    [ProducesResponseType<IReadOnlyList<CatalogRuleResponse>>(StatusCodes.Status200OK)]
    public IReadOnlyList<CatalogRuleResponse> Catalog()
    {
        var settings = _options.CurrentValue;

        return RuleCatalog.All
            .Select(rule =>
            {
                var (warning, critical) = RuleCatalog.Levels(rule, settings);
                var guidance = RuleGuidance.For(rule.Id);

                return new CatalogRuleResponse(
                    rule.Id,
                    rule.Name,
                    rule.Description,
                    rule.Unit.ToString().ToLowerInvariant(),
                    rule.Noun,
                    rule.Headline,
                    rule.Recovery,
                    rule.PartLabel?.TrimEnd(':'),
                    rule.LowerIsWorse,
                    RuleCatalog.Enabled(rule, settings),
                    warning,
                    critical,
                    guidance.Meaning,
                    guidance.Steps.Select(step => new FixStepResponse(step.Text, step.Script)).ToList());
            })
            .ToList();
    }

    /// <summary>
    /// Returns one alert, open or resolved within the history kept (90 days by default). Its chart covers the window
    /// the screen's time range names (ADR 0022); without one, it runs from before the alert opened to a while after it
    /// resolved, or to now, as for a link in a notification.
    /// </summary>
    /// <param name="id">The alert's ID.</param>
    /// <param name="from">Start of the chart's window, in ISO 8601. Given together with <paramref name="to"/>.</param>
    /// <param name="to">End of the chart's window, in ISO 8601; a window that ends after now ends now.</param>
    /// <param name="cancellationToken">Cancels the reads when the client goes away.</param>
    /// <returns>The details.</returns>
    /// <response code="200">The details.</response>
    /// <response code="400">Only one end of the window is given, or it is not positive or longer than 31 days.</response>
    /// <response code="404">No alert has this ID, or it resolved longer ago than the history is kept.</response>
    [HttpGet("{id:guid}")]
    [ProducesResponseType<AlertDetailsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetAsync(
        Guid id,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        CancellationToken cancellationToken)
    {
        AlertWindow? window = null;

        if (from is not null || to is not null)
        {
            if (from is not { } start || to is not { } end || start >= end || end - start > _maxWindow)
            {
                return Problem(
                    title: $"Give both from and to, a positive window of at most {_maxWindow.TotalDays} days.",
                    statusCode: StatusCodes.Status400BadRequest);
            }

            window = new AlertWindow(start, end);
        }

        // An alert outside the person's environments or blocks is not found, as one that does not exist (ADR 0047).
        return await _details.BuildAsync(id, window, Viewer(), cancellationToken) is { } details
            && _access.Current.Scope.SeesBlock($"{details.Block.Kind}:{details.Environment}:{details.Block.Name}")
            ? Ok(details.Hide(_access.Current))
            : NotFound();
    }

    // The start of the period: midnight in the viewer's zone, the given number of days back, today counting as one.
    private DateTimeOffset? Period(int? days, TimeZoneInfo zone)
    {
        var count = days ?? _defaultDays;

        if (count < 1 || count > _options.CurrentValue.HistoryDays)
        {
            return null;
        }

        return TimeZones.LocalMidnight(_clock.GetUtcNow(), zone, count - 1);
    }

    // No zone means UTC, as before VEY-22; a name that is not an IANA zone is refused.
    // A built-in rule, or a rule on a log query by its alerts' rule name (ADR 0060).
    private static bool Known(string name) => AlertRules.All.Contains(name) || LogRuleIds.TryParse(name, out _);

    private static bool ZoneOf(string? name, out TimeZoneInfo zone)
    {
        if (string.IsNullOrEmpty(name))
        {
            zone = TimeZoneInfo.Utc;

            return true;
        }

        var known = TimeZones.TryFind(name, out var found);
        zone = found ?? TimeZoneInfo.Utc;

        return known;
    }

    private ObjectResult ZoneProblem() => Problem(
        title: "The time zone must be an IANA name, such as Europe/Berlin.",
        statusCode: StatusCodes.Status400BadRequest);

    private ObjectResult DaysProblem() => Problem(
        title: $"The days must be between 1 and {_options.CurrentValue.HistoryDays}.",
        statusCode: StatusCodes.Status400BadRequest);

    // The signed-in person, who alone sees the messages to their own channel (ADR 0065).
    private Guid? Viewer() =>
        Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : null;
}
