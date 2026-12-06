namespace Veyra.Query.Routes.Api;

/// <summary>One part of a route's time: a dependency, the service's own code, or the rest folded together.</summary>
/// <param name="Kind">
/// <c>service</c> (another service answered), <c>host</c>, <c>database</c>, <c>own</c> (the time outside its calls), or
/// <c>others</c> (the smaller parts together).
/// </param>
/// <param name="Target">
/// The other service's operation, the host, or the statement (masked as on <see cref="RequestWaitResponse"/>); empty
/// for <c>own</c> and <c>others</c>.
/// </param>
/// <param name="Service">The service that answered, for <c>service</c>.</param>
/// <param name="CallsPerRequest">Calls per request, over every request read.</param>
/// <param name="MsPerRequest">Milliseconds per request, over every request read.</param>
/// <param name="UsualMsPerRequest">The same in the period before; null without requests there.</param>
/// <param name="MostPerRequest">The most calls in one request; ten or more to one statement is an N+1.</param>
/// <param name="NPlusOne">Whether a request ran the statement ten or more times (ADR 0035).</param>
/// <param name="Targets">How many targets the part stands for: 1, or how many <c>others</c> folds.</param>
public sealed record TimePartResponse(
    string Kind,
    string Target,
    string? Service,
    double CallsPerRequest,
    double MsPerRequest,
    double? UsualMsPerRequest,
    int MostPerRequest,
    bool NPlusOne,
    int Targets)
{
    /// <summary>
    /// For <c>database</c>: whether every call carried <c>db.query.summary</c>, so <see cref="Target"/> is that summary
    /// rather than the statement's text. A screen searches for it under the attribute it came from.
    /// </summary>
    public bool Summarized { get; init; }
}
