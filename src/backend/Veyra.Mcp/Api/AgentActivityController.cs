using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;
using Veyra.Core.Security;
using Veyra.Mcp.Calls;

namespace Veyra.Mcp.Api;

/// <summary>
/// What AI agents did, for Admins on Settings → AI access (ADR 0084): totals over a window, the calls themselves,
/// exactly what one call answered while it is kept, and the calls live as they happen.
/// </summary>
[ApiController]
[Route("api/v1/agent-activity")]
[Authorize(Policy = VeyraPolicies.Admin)]
public sealed class AgentActivityController : ControllerBase
{
    private const int _mostDays = 90;

    private static readonly HashSet<string> _outcomes = new(StringComparer.Ordinal) { "answered", "refused", "failed" };

    private readonly AgentCallStore _store;
    private readonly AgentCallFeed _feed;
    private readonly TimeProvider _clock;
    private readonly JsonSerializerOptions _json;

    /// <summary>Creates the controller.</summary>
    /// <param name="store">The calls.</param>
    /// <param name="feed">Calls as they happen.</param>
    /// <param name="clock">The time.</param>
    /// <param name="json">The API's JSON settings.</param>
    internal AgentActivityController(
        AgentCallStore store,
        AgentCallFeed feed,
        TimeProvider clock,
        IOptions<Microsoft.AspNetCore.Mvc.JsonOptions> json)
    {
        _store = store;
        _feed = feed;
        _clock = clock;
        _json = json.Value.JsonSerializerOptions;
    }

    /// <summary>What agents did over a window, added up per agent, per tool, and per hour.</summary>
    /// <param name="days">How many days back, 1 to 90; 7 when left out.</param>
    /// <param name="key">Only this agent key's calls.</param>
    /// <param name="cancellationToken">Stops the read.</param>
    /// <returns>The totals.</returns>
    /// <response code="200">The totals.</response>
    [HttpGet("totals")]
    [ProducesResponseType<AgentActivityTotalsResponse>(StatusCodes.Status200OK)]
    public async Task<IActionResult> TotalsAsync(
        [FromQuery] int? days,
        [FromQuery] Guid? key,
        CancellationToken cancellationToken)
    {
        var now = _clock.GetUtcNow();
        var totals = await _store.TotalsAsync(now.AddDays(-Days(days)), now, key, cancellationToken);

        return Ok(AgentActivityTotalsResponse.From(totals));
    }

    /// <summary>The calls of a window, newest first, without what they answered.</summary>
    /// <param name="days">How many days back, 1 to 90; 7 when left out.</param>
    /// <param name="key">Only this agent key's calls.</param>
    /// <param name="tool">Only this tool's calls.</param>
    /// <param name="outcome">Only answered, refused, or failed calls.</param>
    /// <param name="cursor">The cursor of the page before.</param>
    /// <param name="limit">At most this many, up to 200; 50 when left out.</param>
    /// <param name="cancellationToken">Stops the read.</param>
    /// <returns>A page of calls.</returns>
    /// <response code="200">The calls.</response>
    /// <response code="400">The outcome or the cursor is not one Veyra knows.</response>
    [HttpGet("calls")]
    [ProducesResponseType<AgentCallPageResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> CallsAsync(
        [FromQuery] int? days,
        [FromQuery] Guid? key,
        [FromQuery] string? tool,
        [FromQuery] string? outcome,
        [FromQuery] string? cursor,
        [FromQuery] int? limit,
        CancellationToken cancellationToken)
    {
        if (outcome is not null && !_outcomes.Contains(outcome))
        {
            return Problem("The outcome is answered, refused, or failed.", statusCode: StatusCodes.Status400BadRequest);
        }

        (DateTimeOffset, Guid)? before = null;

        if (cursor is not null)
        {
            if (AgentCallCursor.Read(cursor) is not { } read)
            {
                return Problem("That cursor is not one Veyra gave.", statusCode: StatusCodes.Status400BadRequest);
            }

            before = read;
        }

        var now = _clock.GetUtcNow();
        var size = Math.Clamp(limit ?? 50, 1, 200);
        var calls = await _store.ListAsync(
            new AgentCallFilter(now.AddDays(-Days(days)), now.AddMinutes(1), key, tool, outcome, before, size + 1),
            cancellationToken);
        var page = calls.Take(size).ToList();
        var next = calls.Count > size ? AgentCallCursor.Write(page[^1].At, page[^1].Id) : null;

        return Ok(new AgentCallPageResponse(page.Select(AgentCallResponse.From).ToList(), next));
    }

    /// <summary>One call with exactly what the agent got, while it is kept (7 days).</summary>
    /// <param name="id">The call.</param>
    /// <param name="cancellationToken">Stops the read.</param>
    /// <returns>The call.</returns>
    /// <response code="200">The call.</response>
    /// <response code="404">No such call, or it is past 90 days.</response>
    [HttpGet("calls/{id:guid}")]
    [ProducesResponseType<AgentCallResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> CallAsync(Guid id, CancellationToken cancellationToken) =>
        await _store.FindAsync(id, cancellationToken) is { } call
            ? Ok(AgentCallResponse.From(call))
            : NotFound();

    /// <summary>Calls as they happen, as server-sent events named <c>call</c>, until the Admin leaves.</summary>
    /// <param name="cancellationToken">Ends the stream.</param>
    /// <returns>A task that ends with the stream.</returns>
    /// <response code="200">The stream.</response>
    [HttpGet("live")]
    [Produces("text/event-stream")]
    public async Task LiveAsync(CancellationToken cancellationToken)
    {
        var response = Response;
        HttpContext.Features.Get<IHttpResponseBodyFeature>()?.DisableBuffering();
        response.ContentType = "text/event-stream";
        response.Headers.CacheControl = "no-cache, no-transform";
        response.Headers["X-Accel-Buffering"] = "no";
        await response.StartAsync(cancellationToken);
        await response.WriteAsync(": open\n\n", cancellationToken);
        await response.Body.FlushAsync(cancellationToken);

        using var heartbeat = new PeriodicTimer(TimeSpan.FromSeconds(15), _clock);
        var beats = BeatAsync(heartbeat, response, cancellationToken);

        try
        {
            await foreach (var call in _feed.WatchAsync(cancellationToken))
            {
                var line = JsonSerializer.Serialize(AgentCallResponse.From(call), _json);
                await response.WriteAsync($"event: call\ndata: {line}\n\n", cancellationToken);
                await response.Body.FlushAsync(cancellationToken);
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            // The Admin left.
        }

        heartbeat.Dispose();
        await beats;
    }

    private static int Days(int? days) => Math.Clamp(days ?? 7, 1, _mostDays);

    private static async Task BeatAsync(PeriodicTimer timer, HttpResponse response, CancellationToken cancellationToken)
    {
        try
        {
            while (await timer.WaitForNextTickAsync(cancellationToken))
            {
                await response.WriteAsync(": heartbeat\n\n", cancellationToken);
                await response.Body.FlushAsync(cancellationToken);
            }
        }
        catch (OperationCanceledException)
        {
            // The stream ended.
        }
    }
}
