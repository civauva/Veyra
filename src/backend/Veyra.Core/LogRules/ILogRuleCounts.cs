namespace Veyra.Core.LogRules;

/// <summary>
/// Reads the lines each log rule matched (ADR 0060 section 5), from the counts written with the lines, never from the
/// records. The Storage module implements it; Alerting checks its rules through it.
/// </summary>
public interface ILogRuleCounts
{
    /// <summary>
    /// Adds up each rule's lines over its window, ending now: the current minute and the whole minutes before it.
    /// </summary>
    /// <param name="windows">Each rule, the version of its query, and its window.</param>
    /// <param name="now">The end of every window.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The lines of each rule, zero for a rule that matched none.</returns>
    Task<IReadOnlyDictionary<Guid, long>> SumAsync(
        IReadOnlyList<LogRuleWindow> windows,
        DateTimeOffset now,
        CancellationToken cancellationToken);

    /// <summary>
    /// The lines one rule matched per minute, every version of its query together, for its alert's chart.
    /// </summary>
    /// <param name="rule">The rule's ID.</param>
    /// <param name="since">The first minute, inclusive.</param>
    /// <param name="until">The end, inclusive.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The minutes with lines, oldest first.</returns>
    Task<IReadOnlyList<LogRuleMinute>> MinutesAsync(
        Guid rule,
        DateTimeOffset since,
        DateTimeOffset until,
        CancellationToken cancellationToken);
}
