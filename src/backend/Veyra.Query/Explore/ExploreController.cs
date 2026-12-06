using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Veyra.Core.Security;
using Veyra.Query.Explore.Api;
using Veyra.Query.Logs;

namespace Veyra.Query.Explore;

/// <summary>
/// Explore's query bar (ADR 0058): the query parsed once, in the language of ADR 0024, for every signal. Each tab reads
/// and counts through its own signal's endpoints, which take the same <c>q</c>.
/// </summary>
[ApiController]
[Route("api/v1/explore")]
[Authorize]
public sealed class ExploreController : ControllerBase
{
    private readonly ICallerAccess _access;

    /// <summary>Creates the controller. MVC calls it for every request.</summary>
    /// <param name="access">The person's access, for what their teams hide (ADR 0047).</param>
    public ExploreController(ICallerAccess access)
    {
        _access = access;
    }

    /// <summary>
    /// Splits Explore's query into its terms, and says for each signal whether it can use them and, if not, which term
    /// stops it and why: <c>level:</c> on traces, or an attribute on metrics.
    /// </summary>
    /// <remarks>
    /// The parse reads no telemetry, so it is open to everyone signed in; each signal's reads keep to its own area
    /// (ADR 0047). What the person's teams hide is refused here with the reason the reads give.
    /// </remarks>
    /// <param name="q">The query.</param>
    /// <returns>The terms and each signal's use of them.</returns>
    /// <response code="200">The terms, none for an empty query, and each signal.</response>
    /// <response code="400">
    /// The query does not parse; <c>position</c> and <c>expected</c> say where and what was expected.
    /// </response>
    [HttpGet("parse")]
    [ProducesResponseType<ExploreParseResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public IActionResult Parse([FromQuery] string? q)
    {
        var parse = LogQueryParser.Parse(q);

        if (parse.Error is { } error)
        {
            return LogRequests.Problem(this, new LogFilterProblem(error.Message, error.Position, error.Expected));
        }

        var access = _access.Current;

        ExploreSignalResponse Signal(ExploreSignal signal)
        {
            var refusals = ExploreTerms.Refusals(parse.Terms, signal, access)
                .Select(refusal => new ExploreRefusalResponse(refusal.Start, refusal.End, refusal.Reason))
                .ToList();

            return new ExploreSignalResponse(refusals.Count == 0, refusals);
        }

        return Ok(new ExploreParseResponse(
            parse.Terms
                .Select(term => new LogQueryTermResponse(
                    term.Field.ToString().ToLowerInvariant(),
                    term.Op,
                    term.Value,
                    term.Start,
                    term.End,
                    term.Key))
                .ToList(),
            new ExploreSignalsResponse(
                Signal(ExploreSignal.Logs),
                Signal(ExploreSignal.Traces),
                Signal(ExploreSignal.Metrics))));
    }
}
