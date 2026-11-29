using Veyra.Core.Activity;

namespace Veyra.Query.Tests.Metrics;

/// <summary>The activity store with only the records a test adds, newest first, and no live view.</summary>
public sealed class FakeActivitySearch : IDatabaseActivitySearch
{
    /// <summary>The records a test adds.</summary>
    public List<ActivityRecord> Records { get; } = [];

    public Task<SessionSnapshot?> GetSessionsAsync(
        string block,
        DateTimeOffset at,
        TimeSpan maxAge,
        CancellationToken cancellationToken) =>
        Task.FromResult<SessionSnapshot?>(null);

    public Task<IReadOnlyList<SessionSnapshot>> ListLatestSessionsAsync(
        DateTimeOffset now,
        TimeSpan maxAge,
        CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<SessionSnapshot>>([]);

    public Task<IReadOnlyList<ActivityRecord>> ListRecordsAsync(
        string block,
        string kind,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        IReadOnlyCollection<string>? keys,
        int limit,
        CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<ActivityRecord>>(Records
            .Where(record => record.Block == block
                && record.Kind == kind
                && record.SampledAt >= periodStart
                && record.SampledAt <= periodEnd
                && (keys is null || keys.Contains(record.Key)))
            .OrderByDescending(record => record.SampledAt)
            .Take(limit)
            .ToList());

    public Task<IReadOnlyList<ActivityRecord>> ListRecordsMatchingAsync(
        string block,
        string kind,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        ActivityAttributeMatch match,
        int limit,
        CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<ActivityRecord>>([]);

    public Task<IReadOnlyList<SessionSample>> ListBlockingAsync(
        string block,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        int limit,
        CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<SessionSample>>([]);

    public Task<IReadOnlyList<SessionCaller>> ListCallersAsync(
        string block,
        string queryHash,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<SessionCaller>>([]);
}
