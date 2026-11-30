namespace Veyra.Alerting.NPlusOne;

/// <summary>
/// Settings of the built-in rule for N+1 queries on a route, bound from <c>Veyra:Alerting:NPlusOne</c> (ADR 0035).
/// </summary>
/// <remarks>
/// The rule raises a caution on a service when one of its requests ran the same database statement at least
/// <see cref="Calls"/> times. It reads the traces of the busiest services every five minutes, so it is off until an
/// Admin turns it on.
/// </remarks>
public sealed class NPlusOneOptions
{
    /// <summary>Whether the rule runs. Off by default.</summary>
    public bool Enabled { get; set; }

    /// <summary>
    /// The calls of one statement in one request that count as an N+1. Defaults to 10, as the trace screen marks.
    /// </summary>
    public int Calls { get; set; } = 10;
}
