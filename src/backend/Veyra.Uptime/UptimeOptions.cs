namespace Veyra.Uptime;

/// <summary>
/// The Uptime module's settings, bound from <c>Veyra:Uptime</c> and edited on the Settings screen (ADR 0017, ADR
/// 0049).
/// </summary>
public sealed class UptimeOptions
{
    /// <summary>How many checks run at once at most. More wait for the next free slot.</summary>
    public int MaxParallel { get; set; } = 16;

    /// <summary>How many days each run's result is kept, for the response time and the recent results.</summary>
    public int ResultDays { get; set; } = 30;

    /// <summary>How many days outages are kept; uptime over a range is read from them.</summary>
    public int OutageDays { get; set; } = 90;
}
