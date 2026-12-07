using Veyra.Core.Topology;

namespace Veyra.Alerting.Tests.Digest;

/// <summary>Call counts by window start, as the Storage module would add them up (ADR 0043).</summary>
internal sealed class FakeCallCounts : ICallCounts
{
    /// <summary>The calls each window answers, by its start.</summary>
    public Dictionary<DateTimeOffset, IReadOnlyList<CallCount>> Windows { get; } = [];

    /// <inheritdoc />
    public Task<IReadOnlyList<CallCount>> ListAsync(
        DateTimeOffset windowStart,
        DateTimeOffset windowEnd,
        IReadOnlyList<string>? environments,
        CancellationToken cancellationToken) =>
        Task.FromResult(Windows.GetValueOrDefault(windowStart) ?? []);

    /// <inheritdoc />
    public Task<IReadOnlyList<ServiceHost>> ListHostsAsync(
        DateTimeOffset since,
        IReadOnlyList<string>? environments,
        CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<ServiceHost>>([]);
}
