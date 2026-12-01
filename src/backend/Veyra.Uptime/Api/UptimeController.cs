using System.Globalization;
using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Veyra.Core.Alerts;
using Veyra.Core.Audit;
using Veyra.Core.Security;
using Veyra.Core.Uptime;
using Veyra.Uptime.Checks;
using Veyra.Uptime.Store;

namespace Veyra.Uptime.Api;

/// <summary>
/// The uptime checks (ADR 0049): everyone who opens the Uptime area reads them, within their scope; Editors add,
/// change, pause, and delete them, and every change goes into the audit trail.
/// </summary>
[ApiController]
[Route("api/v1/uptime/checks")]
[Authorize(Policy = AreaPolicies.UptimeView)]
[UptimeErrors]
public sealed class UptimeController : ControllerBase
{
    private static readonly TimeSpan _defaultRange = TimeSpan.FromHours(24);

    private static readonly TimeSpan _maxRange = TimeSpan.FromDays(365);

    // A chart of at most this many steps is drawn for any range.
    private const int _maxSteps = 240;

    private const int _maxPage = 200;

    private readonly CheckStore _store;

    private readonly TimeProvider _clock;

    private readonly ICallerAccess _access;

    private readonly IAuditWriter _audit;

    /// <summary>Creates the controller. The Uptime module builds it, so its services can stay internal.</summary>
    /// <param name="store">The checks.</param>
    /// <param name="clock">The clock that decides what now is.</param>
    /// <param name="access">The person's access, whose environments and blocks the checks keep to (ADR 0047).</param>
    /// <param name="audit">Records every change to a check (ADR 0041).</param>
    internal UptimeController(CheckStore store, TimeProvider clock, ICallerAccess access, IAuditWriter audit)
    {
        _store = store;
        _clock = clock;
        _access = access;
        _audit = audit;
    }

    /// <summary>Lists the checks: down first, then waiting, up, and paused, each by name.</summary>
    /// <param name="environment">Only the checks of this environment.</param>
    /// <param name="state">Only checks in this state: <c>up</c>, <c>down</c>, <c>waiting</c>, or <c>paused</c>.</param>
    /// <param name="q">Only checks whose name or target holds this text.</param>
    /// <param name="watches">
    /// Only checks that watch this service or host, such as <c>service:shop-api</c> or <c>host:web-01</c> (VEY-150);
    /// a service's or host's page lists its checks with it.
    /// </param>
    /// <param name="from">The start of the range uptime is read over, in ISO 8601; 24 hours ago when not given.</param>
    /// <param name="to">The end of the range; now when not given.</param>
    /// <param name="cancellationToken">Cancels the reads when the client goes away.</param>
    /// <returns>The checks, and how many are in each state.</returns>
    /// <response code="200">The checks.</response>
    /// <response code="400">The state, what the checks watch, or the range is not valid.</response>
    /// <response code="404">The person's teams do not see the environment (ADR 0047).</response>
    [HttpGet]
    [ProducesResponseType<CheckListResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ListAsync(
        [FromQuery] string? environment,
        [FromQuery] string? state,
        [FromQuery] string? q,
        [FromQuery] string? watches,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        CancellationToken cancellationToken)
    {
        CheckWatches? watched = null;

        if (!string.IsNullOrEmpty(watches))
        {
            if (!CheckWatches.TryParse(watches, out var parsed))
            {
                return Problem(
                    title: "Say what the checks watch as service:name or host:name.",
                    statusCode: StatusCodes.Status400BadRequest);
            }

            watched = parsed;
        }

        UptimeState? wanted = null;

        if (!string.IsNullOrEmpty(state))
        {
            if (!Enum.TryParse<UptimeState>(state, ignoreCase: true, out var parsed)
                || !Enum.IsDefined(parsed)
                || int.TryParse(state, out _))
            {
                return Problem(
                    title: "The state is up, down, waiting, or paused.",
                    statusCode: StatusCodes.Status400BadRequest);
            }

            wanted = parsed;
        }

        if (Range(from, to) is not { } range)
        {
            return RangeProblem();
        }

        var scope = _access.Current.Scope;
        var requested = string.IsNullOrEmpty(environment) ? null : new[] { environment };

        if (!scope.Allows(requested))
        {
            return NotFound();
        }

        var checks = (await _store.ListAsync(
                new CheckListQuery(scope.Narrow(requested), null, q, watched),
                cancellationToken))
            .Where(Sees)
            .ToList();
        var shown = wanted is { } only ? checks.Where(check => check.State == only).ToList() : checks;
        var uptime = await _store.UptimeAsync(
            shown.Select(check => check.Id).ToList(),
            range.From,
            range.To,
            cancellationToken);

        return Ok(new CheckListResponse(
            shown.Select(check => CheckResponse.From(check, uptime.GetValueOrDefault(check.Id))).ToList(),
            checks.Count(check => check.State == UptimeState.Up),
            checks.Count(check => check.State == UptimeState.Down),
            checks.Count(check => check.State == UptimeState.Waiting),
            checks.Count(check => check.State == UptimeState.Paused)));
    }

    /// <summary>Reads one check, with its uptime and its response time over the range.</summary>
    /// <param name="id">The check's ID.</param>
    /// <param name="from">The start of the range, in ISO 8601; 24 hours ago when not given.</param>
    /// <param name="to">The end of the range; now when not given.</param>
    /// <param name="cancellationToken">Cancels the reads when the client goes away.</param>
    /// <returns>The check.</returns>
    /// <response code="200">The check.</response>
    /// <response code="400">The range is not valid.</response>
    /// <response code="404">No check has this ID, or the person's teams do not see it.</response>
    [HttpGet("{id:guid}")]
    [ProducesResponseType<CheckDetailResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> GetAsync(
        Guid id,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        CancellationToken cancellationToken)
    {
        if (Range(from, to) is not { } range)
        {
            return RangeProblem();
        }

        if (await FindAsync(id, cancellationToken) is not { } check)
        {
            return NotFound();
        }

        var uptime = await _store.UptimeAsync([check.Id], range.From, range.To, cancellationToken);
        var step = Step(range, check.Settings.IntervalSeconds);
        var buckets = await _store.ResponseTimesAsync(check.Id, range.From, range.To, step, cancellationToken);
        var outages = await _store.ListOutagesAsync(check.Id, range.From, range.To, _maxPage, cancellationToken);

        return Ok(new CheckDetailResponse(
            CheckResponse.From(check, uptime.GetValueOrDefault(check.Id)),
            (int)step.TotalSeconds,
            buckets.Select(bucket => new ResponseTimeResponse(
                    bucket.At,
                    bucket.AverageMs is { } ms ? Math.Round(ms, 1) : null,
                    bucket.Runs,
                    bucket.Failed))
                .ToList(),
            outages.Count));
    }

    /// <summary>
    /// Lists a check's outages that overlap the range, the newest first: a part of the Advanced view.
    /// </summary>
    /// <param name="id">The check's ID.</param>
    /// <param name="from">The start of the range, in ISO 8601; 24 hours ago when not given.</param>
    /// <param name="to">The end of the range; now when not given.</param>
    /// <param name="cancellationToken">Cancels the read when the client goes away.</param>
    /// <returns>At most 200 outages.</returns>
    /// <response code="200">The outages.</response>
    /// <response code="400">The range is not valid.</response>
    /// <response code="403">The person's teams keep them to the Simple view.</response>
    /// <response code="404">No check has this ID, or the person's teams do not see it.</response>
    [HttpGet("{id:guid}/outages")]
    [Authorize(Policy = AreaPolicies.AdvancedView)]
    [ProducesResponseType<IReadOnlyList<OutageResponse>>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> OutagesAsync(
        Guid id,
        [FromQuery] DateTimeOffset? from,
        [FromQuery] DateTimeOffset? to,
        CancellationToken cancellationToken)
    {
        if (Range(from, to) is not { } range)
        {
            return RangeProblem();
        }

        if (await FindAsync(id, cancellationToken) is null)
        {
            return NotFound();
        }

        var now = _clock.GetUtcNow();
        var outages = await _store.ListOutagesAsync(id, range.From, range.To, _maxPage, cancellationToken);

        return Ok(outages
            .Select(outage => new OutageResponse(
                outage.StartedAt,
                outage.EndedAt,
                (long)((outage.EndedAt ?? now) - outage.StartedAt).TotalSeconds,
                outage.Detail))
            .ToList());
    }

    /// <summary>Lists a check's results, the newest first, a page at a time: a part of the Advanced view.</summary>
    /// <param name="id">The check's ID.</param>
    /// <param name="before">Only results before this time, from the last page's <c>next</c>.</param>
    /// <param name="limit">How many results, 1 to 200; 50 when not given.</param>
    /// <param name="cancellationToken">Cancels the read when the client goes away.</param>
    /// <returns>A page of results.</returns>
    /// <response code="200">The results.</response>
    /// <response code="400">The limit is not between 1 and 200.</response>
    /// <response code="403">The person's teams keep them to the Simple view.</response>
    /// <response code="404">No check has this ID, or the person's teams do not see it.</response>
    [HttpGet("{id:guid}/results")]
    [Authorize(Policy = AreaPolicies.AdvancedView)]
    [ProducesResponseType<ResultPageResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ResultsAsync(
        Guid id,
        [FromQuery] DateTimeOffset? before,
        [FromQuery] int? limit,
        CancellationToken cancellationToken)
    {
        var size = limit ?? 50;

        if (size is < 1 or > _maxPage)
        {
            return Problem(
                title: $"The limit is between 1 and {_maxPage}.",
                statusCode: StatusCodes.Status400BadRequest);
        }

        if (await FindAsync(id, cancellationToken) is null)
        {
            return NotFound();
        }

        var results = await _store.ListResultsAsync(id, before, size, cancellationToken);

        return Ok(new ResultPageResponse(
            results.Select(result => new ResultResponse(result.At, result.Ok, result.Ms, result.Detail)).ToList(),
            results.Count == size ? results[^1].At : null));
    }

    /// <summary>Adds a check. A Windows service check reaches its agent with the agent's next contact.</summary>
    /// <param name="input">What to check and how.</param>
    /// <param name="cancellationToken">Cancels the write when the client goes away.</param>
    /// <returns>The check.</returns>
    /// <response code="201">The check.</response>
    /// <response code="400">A field is not valid; <c>errors</c> says which and why.</response>
    /// <response code="403">The person may not edit uptime checks.</response>
    /// <response code="404">The person's teams do not see the environment or the check's block.</response>
    /// <response code="409">Another check of the environment has the name.</response>
    [HttpPost]
    [Authorize(Policy = AreaPolicies.UptimeEdit)]
    [ProducesResponseType<CheckResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> CreateAsync([FromBody] CheckInput input, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(input);

        var validation = CheckRules.Validate(input);

        if (validation.Settings is not { } settings)
        {
            return Invalid(validation);
        }

        if (!SeesBlock(settings))
        {
            return NotFound();
        }

        var now = _clock.GetUtcNow();
        var created = await _store.CreateAsync(settings, Actor(), now, cancellationToken);

        await AuditAsync(
            VeyraAudit.CheckCreated,
            created,
            $"Added the uptime check {Describe(created)}.",
            cancellationToken);

        return Created($"/api/v1/uptime/checks/{created.Id}", CheckResponse.From(created, null));
    }

    /// <summary>
    /// Changes a check, or pauses or resumes it with <c>enabled</c>. Its failures in a row start again.
    /// </summary>
    /// <param name="id">The check's ID.</param>
    /// <param name="input">Its new settings, all of them.</param>
    /// <param name="cancellationToken">Cancels the write when the client goes away.</param>
    /// <returns>The check.</returns>
    /// <response code="200">The check.</response>
    /// <response code="400">A field is not valid; <c>errors</c> says which and why.</response>
    /// <response code="403">The person may not edit uptime checks.</response>
    /// <response code="404">No check has this ID, or the person's teams do not see it or where it moves.</response>
    /// <response code="409">Another check of the environment has the name.</response>
    [HttpPut("{id:guid}")]
    [Authorize(Policy = AreaPolicies.UptimeEdit)]
    [ProducesResponseType<CheckResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> UpdateAsync(
        Guid id,
        [FromBody] CheckInput input,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(input);

        var validation = CheckRules.Validate(input);

        if (validation.Settings is not { } settings)
        {
            return Invalid(validation);
        }

        if (await FindAsync(id, cancellationToken) is not { } before || !SeesBlock(settings))
        {
            return NotFound();
        }

        var updated = await _store.UpdateAsync(id, settings, Actor(), _clock.GetUtcNow(), cancellationToken);

        if (updated is null)
        {
            return NotFound();
        }

        var words = before.Settings.Enabled == settings.Enabled
            ? $"Changed the uptime check {Describe(updated)}."
            : settings.Enabled
                ? $"Resumed the uptime check {Describe(updated)}."
                : $"Paused the uptime check {Describe(updated)}.";

        await AuditAsync(VeyraAudit.CheckChanged, updated, words, cancellationToken);

        return Ok(CheckResponse.From(updated, null));
    }

    /// <summary>Deletes a check with its history. Its open alerts resolve with the next rule run.</summary>
    /// <param name="id">The check's ID.</param>
    /// <param name="cancellationToken">Cancels the write when the client goes away.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The check is deleted.</response>
    /// <response code="403">The person may not edit uptime checks.</response>
    /// <response code="404">No check has this ID, or the person's teams do not see it.</response>
    [HttpDelete("{id:guid}")]
    [Authorize(Policy = AreaPolicies.UptimeEdit)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteAsync(Guid id, CancellationToken cancellationToken)
    {
        if (await FindAsync(id, cancellationToken) is null
            || await _store.DeleteAsync(id, cancellationToken) is not { } deleted)
        {
            return NotFound();
        }

        await AuditAsync(
            VeyraAudit.CheckDeleted,
            deleted,
            $"Deleted the uptime check {Describe(deleted)}.",
            cancellationToken);

        return NoContent();
    }

    /// <summary>Reads a check the person sees; one they do not see is not found, as one that does not exist.</summary>
    private async Task<CheckRow?> FindAsync(Guid id, CancellationToken cancellationToken) =>
        await _store.GetAsync(id, cancellationToken) is { } check && Sees(check) ? check : null;

    private bool Sees(CheckRow check) => SeesBlock(check.Settings);

    private bool SeesBlock(CheckSettings settings) =>
        _access.Current.Scope.SeesBlock(AlertBlockKind.Check, settings.Environment, settings.Name);

    private (DateTimeOffset From, DateTimeOffset To)? Range(DateTimeOffset? from, DateTimeOffset? to)
    {
        var now = _clock.GetUtcNow();
        var end = to is { } given && given < now ? given : now;
        var start = from ?? end - _defaultRange;

        return start < end && end - start <= _maxRange ? (start, end) : null;
    }

    private ObjectResult RangeProblem() => Problem(
        title: $"Give a range that starts before it ends, of at most {_maxRange.TotalDays} days.",
        statusCode: StatusCodes.Status400BadRequest);

    /// <summary>The length of a chart step: whole minutes, at least the check's interval, at most 240 steps.</summary>
    private static TimeSpan Step((DateTimeOffset From, DateTimeOffset To) range, int intervalSeconds)
    {
        var seconds = Math.Max(intervalSeconds, (range.To - range.From).TotalSeconds / _maxSteps);

        return TimeSpan.FromMinutes(Math.Max(1, Math.Ceiling(seconds / 60)));
    }

    private BadRequestObjectResult Invalid(CheckValidation validation)
    {
        var errors = new ModelStateDictionary();

        foreach (var (field, message) in validation.Problems)
        {
            errors.AddModelError(field, message);
        }

        return BadRequest(new ValidationProblemDetails(errors)
        {
            Title = "Some of the check's fields need a change.",
            Status = StatusCodes.Status400BadRequest,
        });
    }

    private string Actor() =>
        User.FindFirstValue(ClaimTypes.Name) is { Length: > 0 } name
            ? name
            : User.FindFirstValue(ClaimTypes.Email) ?? "Someone";

    private static string Describe(CheckRow check)
    {
        var settings = check.Settings;
        var what = settings.Service is { } service ? $"{service} on {settings.Target}" : settings.Target;

        return string.Create(CultureInfo.InvariantCulture, $"{settings.Name} ({settings.Kind} {what})");
    }

    private Task AuditAsync(string action, CheckRow check, string body, CancellationToken cancellationToken) =>
        _audit.WriteAsync(
            [
                new AuditRecord(
                    _clock.GetUtcNow(),
                    VeyraAudit.Service,
                    check.Settings.Environment,
                    action,
                    Actor(),
                    $"check:{check.Settings.Environment}/{check.Settings.Name}",
                    "success",
                    body,
                    null,
                    null,
                    new Dictionary<string, string> { ["veyra.uptime.check.id"] = check.Id.ToString() },
                    new Dictionary<string, string>()),
            ],
            cancellationToken);
}
