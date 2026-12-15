namespace Veyra.Core.Activity;

/// <summary>
/// Reads which statements waited on a database server in a period, from the live view's reads (ADR 0020, ADR 0058).
/// The Storage module implements it; the Query module reads through it.
/// </summary>
public interface IWaitedStatements
{
    /// <summary>The statements the live view saw waiting, sorted and cut by the order asked for.</summary>
    /// <param name="block">The server's block, such as <c>microsoft.sql_server sql-prod-01</c>.</param>
    /// <param name="periodStart">The start of the period.</param>
    /// <param name="periodEnd">The end of the period, exclusive.</param>
    /// <param name="waitTypes">Only waits of these types, such as <c>LCK_M_U</c>; every type when null.</param>
    /// <param name="maxSamples">The most waiting session reads read, the newest first, so the cost is bounded.</param>
    /// <param name="order">The order the statements are sorted by before the cut.</param>
    /// <param name="queryHashes">
    /// Only the statements and commands of these keys (<see cref="WaitedStatement.KeyOf"/>), of the same reads; every one
    /// when null.
    /// </param>
    /// <param name="limit">The most statements.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The statements and how many reads were read.</returns>
    Task<WaitedStatements> ListAsync(
        string block,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        IReadOnlyCollection<string>? waitTypes,
        int maxSamples,
        WaitedOrder order,
        IReadOnlyCollection<string>? queryHashes,
        int limit,
        CancellationToken cancellationToken);

    /// <summary>
    /// The time each statement the live view saw waiting waited, from the same reads as <see cref="ListAsync"/>, for
    /// orders the reads cannot sort by alone, such as runs.
    /// </summary>
    /// <param name="block">The server's block.</param>
    /// <param name="periodStart">The start of the period.</param>
    /// <param name="periodEnd">The end of the period, exclusive.</param>
    /// <param name="waitTypes">Only waits of these types; every type when null.</param>
    /// <param name="maxSamples">The most waiting session reads read, the newest first.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>Per key (<see cref="WaitedStatement.KeyOf"/>), the time waited.</returns>
    Task<IReadOnlyDictionary<string, TimeSpan>> WaitedAsync(
        string block,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        IReadOnlyCollection<string>? waitTypes,
        int maxSamples,
        CancellationToken cancellationToken);
}
