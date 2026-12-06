using Veyra.Core.Activity;

namespace Veyra.Query.Tests.Waits;

/// <summary>
/// The waiting statements a test puts in, sorted and cut as the store does, and the last request made for them.
/// </summary>
internal sealed class FakeWaitedStatements : IWaitedStatements
{
    public List<WaitedStatement> Statements { get; } = [];

    public (string Block, DateTimeOffset From, DateTimeOffset To, IReadOnlyCollection<string>? Types)? Asked { get; private set; }

    public (WaitedOrder Order, IReadOnlyCollection<string>? Hashes, int Limit)? Listed { get; private set; }

    public Task<WaitedStatements> ListAsync(
        string block,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        IReadOnlyCollection<string>? waitTypes,
        int maxSamples,
        WaitedOrder order,
        IReadOnlyCollection<string>? queryHashes,
        int limit,
        CancellationToken cancellationToken)
    {
        Asked = (block, periodStart, periodEnd, waitTypes);
        Listed = (order, queryHashes, limit);

        Func<WaitedStatement, double> key = order.Column switch
        {
            WaitedColumn.Longest => statement => statement.LongestWait.TotalMilliseconds,
            WaitedColumn.Sessions => statement => statement.Sessions,
            WaitedColumn.Plans => statement => statement.PlanHashes.Count,
            _ => statement => statement.Waited.TotalMilliseconds,
        };
        var kept = Statements.Where(statement => queryHashes is null || queryHashes.Contains(statement.QueryHash));
        var sorted = (order.Descending ? kept.OrderByDescending(key) : kept.OrderBy(key))
            .ThenBy(statement => statement.QueryHash, StringComparer.Ordinal);

        return Task.FromResult(new WaitedStatements(
            Statements.Sum(statement => statement.Samples),
            [.. sorted.Take(limit)]));
    }

    public Task<IReadOnlyDictionary<string, TimeSpan>> WaitedAsync(
        string block,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        IReadOnlyCollection<string>? waitTypes,
        int maxSamples,
        CancellationToken cancellationToken)
    {
        Asked = (block, periodStart, periodEnd, waitTypes);

        return Task.FromResult<IReadOnlyDictionary<string, TimeSpan>>(
            Statements.ToDictionary(statement => statement.QueryHash, statement => statement.Waited, StringComparer.Ordinal));
    }
}
