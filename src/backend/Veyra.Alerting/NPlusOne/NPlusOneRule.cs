using Veyra.Core.Alerts;
using Veyra.Core.Traces;

namespace Veyra.Alerting.NPlusOne;

/// <summary>
/// The rule for N+1 queries on a route (VEY-99, ADR 0035): what it reads, how often, and how it names an alert. Pure
/// logic, tested without a database.
/// </summary>
internal static class NPlusOneRule
{
    /// <summary>The window of traces read; the alert closes once a read of it finds the repeats gone.</summary>
    public static readonly TimeSpan Window = TimeSpan.FromMinutes(15);

    /// <summary>
    /// How often the rule reads, at most. Each read of a service takes up to a few hundred milliseconds, so the rule
    /// does not read on every round of the other rules.
    /// </summary>
    public static readonly TimeSpan Interval = TimeSpan.FromMinutes(5);

    /// <summary>The most services read in one run, those that logged most in the window first.</summary>
    public const int MaxServices = 20;

    /// <summary>The most requests of one service read, newest first.</summary>
    public const int MaxRequests = 500;

    /// <summary>The longest part an alert names; a longer statement is cut.</summary>
    public const int MaxPart = 160;

    /// <summary>Names the route and the statement: <c>GET /orders · SELECT customers</c>.</summary>
    /// <param name="call">The repeated call.</param>
    /// <returns>The alert's part.</returns>
    public static string Part(RouteCall call)
    {
        ArgumentNullException.ThrowIfNull(call);

        var route = call.Method is { } method ? $"{method} {call.Route}" : call.Route;
        var part = $"{route} · {call.Target}";

        return part.Length <= MaxPart ? part : string.Concat(part.AsSpan(0, MaxPart - 1), "…");
    }

    /// <summary>
    /// The level of a route's statement: advice when one request ran it often enough. Only advice (ADR 0061): an N+1
    /// slows a route down, it does not take it down, so it is a recommendation, never sent.
    /// </summary>
    /// <param name="call">The statement's calls on the route.</param>
    /// <param name="calls">The calls in one request that count as an N+1.</param>
    /// <returns>Advice, or <see langword="null"/> for an HTTP call or fewer calls.</returns>
    public static AlertSeverity? Judge(RouteCall call, int calls)
    {
        ArgumentNullException.ThrowIfNull(call);

        return call.Kind == RouteCallKind.Database && call.MostPerRequest >= calls ? AlertSeverity.Advice : null;
    }
}
