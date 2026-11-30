namespace Veyra.Alerting.NPlusOne;

/// <summary>
/// Settings of the built-in rule for N+1 queries on a route, bound from <c>Veyra:Alerting:NPlusOne</c> (ADR 0035).
/// </summary>
/// <remarks>
/// The rule raises a caution on a service when one of its requests ran the same database statement at least
/// <see cref="Calls"/> times. It reads the traces of the busiest services every five minutes, so it is off until an
/// Admin turns it on. The same reads keep the findings (ADR 0039), which are on by default, so a service's screen says
/// since when an N+1 runs and whether it is gone, whether or not the rule raises alerts.
/// </remarks>
public sealed class NPlusOneOptions
{
    /// <summary>Whether the rule runs. Off by default.</summary>
    public bool Enabled { get; set; }

    /// <summary>
    /// The calls of one statement in one request that count as an N+1. Defaults to 10, as the trace screen marks.
    /// </summary>
    public int Calls { get; set; } = 10;

    /// <summary>
    /// Whether the reads every five minutes keep the N+1s they find (VEY-99, ADR 0039), with the rule on or off. On by
    /// default; with both this and <see cref="Enabled"/> off, the traces are not read.
    /// </summary>
    public bool Findings { get; set; } = true;
}
