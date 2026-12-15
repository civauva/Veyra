using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Alerting.Issues;
using Veyra.Core.Alerts;
using Veyra.Core.Security;

namespace Veyra.Alerting.Api;

/// <summary>
/// Issues (VEY-98, ADR 0036): errors grouped by service, exception type, and the function they were caught in, with
/// their figures of a window. Everyone signed in reads them; Editors resolve, ignore, and reopen them.
/// </summary>
[ApiController]
[Route("api/v1/issues")]
[Authorize(Policy = AreaPolicies.IssuesView)]
public sealed class IssuesController : ControllerBase
{
    /// <summary>The window when none is given.</summary>
    public static readonly TimeSpan DefaultWindow = TimeSpan.FromHours(24);

    /// <summary>The longest window: as long as the errors per hour are kept.</summary>
    public static readonly TimeSpan MaxWindow = IssueStore.HoursKept;

    private readonly IssueStore _issues;

    private readonly TimeProvider _clock;

    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. The Alerting module builds it, so its store can stay internal.</summary>
    /// <param name="issues">The issues.</param>
    /// <param name="clock">The time now, for the default window.</param>
    /// <param name="access">The person's access, whose environments every answer keeps to (ADR 0047).</param>
    internal IssuesController(IssueStore issues, TimeProvider clock, ICallerAccess access)
    {
        _issues = issues;
        _clock = clock;
        _access = access;
    }

    /// <summary>Lists the issues seen in a window, those with the most errors in it first.</summary>
    /// <param name="from">The start of the window; 24 hours before <paramref name="to"/> by default.</param>
    /// <param name="to">The end of the window; now by default.</param>
    /// <param name="environment">One environment, or all of them.</param>
    /// <param name="service">One service, or all of them.</param>
    /// <param name="state"><c>open</c> (the default), <c>resolved</c>, <c>ignored</c>, or <c>all</c>.</param>
    /// <param name="limit">The most issues, from 1 to 200; 100 by default.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The issues, or 400 when a parameter is invalid.</returns>
    [HttpGet]
    [ProducesResponseType<IssueListResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> ListAsync(
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        [FromQuery] string? environment,
        [FromQuery] string? service,
        [FromQuery] string? state,
        [FromQuery] int? limit,
        CancellationToken cancellationToken)
    {
        if (Window(from, to) is not { } window)
        {
            return Problem(title: "The window is from before to, at most 30 days.", statusCode: 400);
        }

        if (!TryState(state, out var only))
        {
            return Problem(title: "The state is open, resolved, ignored, or all.", statusCode: 400);
        }

        if (limit is < 1 or > 200)
        {
            return Problem(title: "The limit is from 1 to 200.", statusCode: 400);
        }

        var issues = await _issues.ListAsync(
            new IssueQuery(
                window.From,
                window.To,
                _access.Current.Scope.Narrow(environment),
                Blank(service),
                only,
                limit ?? 100,
                _access.Current.Scope.Blocks),
            cancellationToken);

        return Ok(new IssueListResponse(issues
            .Select(item => Respond(item.Issue, item.InRange, item.Users, item.Trend, item.NewInRelease))
            .ToList()));
    }

    /// <summary>Opens an issue with its figures of a window, its routes, and the log query of its errors.</summary>
    /// <param name="id">The issue's ID.</param>
    /// <param name="from">The start of the window; 24 hours before <paramref name="to"/> by default.</param>
    /// <param name="to">The end of the window; now by default.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The issue, or 404.</returns>
    [HttpGet("{id:long}")]
    [ProducesResponseType<IssueDetailsResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetAsync(
        long id,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        CancellationToken cancellationToken)
    {
        if (Window(from, to) is not { } window)
        {
            return Problem(title: "The window is from before to, at most 30 days.", statusCode: 400);
        }

        var detail = await _issues.FindAsync(
            id,
            new IssueQuery(window.From, window.To, null, null, null),
            cancellationToken);

        // An issue outside the person's environments is not found, as one that does not exist (ADR 0047).
        return detail is null || !Sees(detail.Issue)
            ? NotFound()
            : Ok(new IssueDetailsResponse(
                Respond(detail.Issue, detail.InRange, detail.Users, detail.Trend, detail.NewInRelease),
                detail.Routes
                    .Select(route => new IssueRouteResponse(route.Route, route.Count, route.LastSeen))
                    .ToList(),
                IssueQueries.Of(detail.Issue)));
    }

    /// <summary>Resolves an issue: someone fixed it. It reopens as a regression when it is seen again.</summary>
    /// <param name="id">The issue's ID.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The issue, or 404.</returns>
    [HttpPost("{id:long}/resolve")]
    [Authorize(Policy = AreaPolicies.IssuesEdit)]
    public Task<IActionResult> ResolveAsync(long id, CancellationToken cancellationToken) =>
        ChangeAsync(id, IssueState.Resolved, cancellationToken);

    /// <summary>Ignores an issue: its errors are counted, but it leaves the open list.</summary>
    /// <param name="id">The issue's ID.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The issue, or 404.</returns>
    [HttpPost("{id:long}/ignore")]
    [Authorize(Policy = AreaPolicies.IssuesEdit)]
    public Task<IActionResult> IgnoreAsync(long id, CancellationToken cancellationToken) =>
        ChangeAsync(id, IssueState.Ignored, cancellationToken);

    /// <summary>Reopens a resolved or ignored issue.</summary>
    /// <param name="id">The issue's ID.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The issue, or 404.</returns>
    [HttpPost("{id:long}/reopen")]
    [Authorize(Policy = AreaPolicies.IssuesEdit)]
    public Task<IActionResult> ReopenAsync(long id, CancellationToken cancellationToken) =>
        ChangeAsync(id, IssueState.Open, cancellationToken);

    private async Task<IActionResult> ChangeAsync(long id, IssueState state, CancellationToken cancellationToken)
    {
        // A change to an issue outside the person's environments finds none (ADR 0047).
        if (_access.Current.Scope.IsLimited)
        {
            var now = _clock.GetUtcNow();
            var found = await _issues.FindAsync(
                id,
                new IssueQuery(now - DefaultWindow, now, null, null, null),
                cancellationToken);

            if (found is not null && !Sees(found.Issue))
            {
                return NotFound();
            }
        }

        var (byId, byName) = Actor();
        var issue = await _issues.ChangeAsync(id, state, byId, byName, cancellationToken);

        return issue is null
            ? NotFound()
            : Ok(Respond(issue, 0, 0, [], newInRelease: false));
    }

    // An issue without an environment keeps an empty one; only those who see every environment see it. Within the
    // environments, an issue is seen with its service (ADR 0047).
    private bool Sees(Issue issue) =>
        _access.Current.Scope.SeesBlock(
            AlertBlockKind.Service,
            issue.Environment.Length == 0 ? null : issue.Environment,
            issue.Service);

    private (DateTimeOffset From, DateTimeOffset To)? Window(DateTimeOffset? from, DateTimeOffset? to)
    {
        var end = to ?? _clock.GetUtcNow();
        var start = from ?? end - DefaultWindow;

        return start < end && end - start <= MaxWindow ? (start, end) : null;
    }

    private static bool TryState(string? state, out IssueState? only)
    {
        (var known, only) = state?.ToLowerInvariant() switch
        {
            null or "" or "open" => (true, (IssueState?)IssueState.Open),
            "resolved" => (true, IssueState.Resolved),
            "ignored" => (true, IssueState.Ignored),
            "all" => (true, null),
            _ => (false, null),
        };

        return known;
    }

    private static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    // An issue's message is an exception's message or, without one, a line's body (ADR 0036): it shows only to someone
    // whose teams show both, as the logs that made it do (ADR 0047, VEY-245).
    private IssueResponse Respond(
        Issue issue,
        long inRange,
        int users,
        IReadOnlyList<int> trend,
        bool newInRelease) =>
        new(
            issue.Id,
            issue.Environment.Length == 0 ? null : issue.Environment,
            issue.Service,
            issue.Type,
            issue.Function,
            SensitiveData.Text(issue.Message, _access.Current.ShowLogBodies && _access.Current.ShowRequestDetails),
            issue.State.ToString(),
            inRange,
            issue.Occurrences,
            users,
            trend,
            issue.FirstSeen,
            issue.LastSeen,
            issue.FirstVersion,
            issue.LastVersion,
            newInRelease,
            issue.StateChangedAt,
            issue.StateChangedBy,
            issue.ResolvedVersion,
            issue.RegressedAt,
            issue.RegressedVersion);

    // Who is signed in, from the session's claims (ADR 0008): the user's ID and display name, or their email when the
    // session carries no name.
    private (Guid? Id, string Name) Actor()
    {
        var id = Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var parsed) ? parsed : (Guid?)null;
        var name = User.FindFirstValue(ClaimTypes.Name) is { Length: > 0 } displayName
            ? displayName
            : User.FindFirstValue(ClaimTypes.Email) ?? "Someone";

        return (id, name);
    }
}
