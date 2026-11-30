using Veyra.Alerting.NPlusOne;
using Veyra.Core.Security;

namespace Veyra.Alerting.Api;

/// <summary>One stored N+1: a statement one request of a route ran ten times or more (VEY-99, ADR 0039).</summary>
/// <param name="Environment">The service's environment, or <see langword="null"/>.</param>
/// <param name="Service">The service.</param>
/// <param name="Method">The route's HTTP method, or <see langword="null"/>.</param>
/// <param name="Route">The route.</param>
/// <param name="Statement">The repeated statement, cut to 500 characters.</param>
/// <param name="FirstSeen">When a read first found it.</param>
/// <param name="LastSeen">When a read last found it.</param>
/// <param name="MostCalls">The most calls in one request any read found.</param>
/// <param name="LatestCalls">The most calls in one request in the latest read that found it.</param>
/// <param name="Reads">How many reads, five minutes apart, found it.</param>
/// <param name="GoneAt">When a read found it no longer repeated, or <see langword="null"/> while it is found.</param>
/// <param name="CameBackAt">When it was found again after it was gone, or <see langword="null"/>.</param>
public sealed record NPlusOneFindingResponse(
    string? Environment,
    string Service,
    string? Method,
    string Route,
    string Statement,
    DateTimeOffset FirstSeen,
    DateTimeOffset LastSeen,
    int MostCalls,
    int LatestCalls,
    int Reads,
    DateTimeOffset? GoneAt,
    DateTimeOffset? CameBackAt)
{
    /// <summary>Copies a stored finding, as a person may see it.</summary>
    /// <param name="finding">The finding as kept.</param>
    /// <param name="showSqlText">
    /// Whether the person's teams show SQL text (ADR 0047); otherwise the statement is the marker, since it may be the
    /// statement's text.
    /// </param>
    /// <returns>The answer.</returns>
    internal static NPlusOneFindingResponse From(NPlusOneFinding finding, bool showSqlText) => new(
        finding.Environment,
        finding.Service,
        finding.Method,
        finding.Route,
        SensitiveData.Text(finding.Statement, showSqlText),
        finding.FirstSeen,
        finding.LastSeen,
        finding.MostCalls,
        finding.LatestCalls,
        finding.Reads,
        finding.GoneAt,
        finding.CameBackAt);
}
