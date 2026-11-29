using Veyra.Core.Telemetry;

namespace Veyra.Alerting.Tests.AgentLoss;

/// <summary>Stored logs for the agent-loss rule: answers searches by the query's service, window, and phrases.</summary>
internal sealed class FakeAgentLogs : ILogSearch
{
    /// <summary>The records the store holds.</summary>
    public List<LogRecord> Records { get; } = [];

    /// <summary>Every search asked of it.</summary>
    public List<LogQuery> Queries { get; } = [];

    /// <summary>Adds a line of the agent on a host.</summary>
    /// <param name="at">When it was written.</param>
    /// <param name="host">The host the agent runs on.</param>
    /// <param name="body">What it says.</param>
    /// <param name="environment">The environment, if the agent names one.</param>
    public void Add(DateTimeOffset at, string host, string body, string? environment = null) =>
        Records.Add(new LogRecord(
            at,
            at,
            LogSeverity.Warning,
            "warn",
            body,
            AgentTelemetry.Service,
            environment,
            null,
            null,
            new Dictionary<string, string>(),
            new Dictionary<string, string> { ["host.name"] = host },
            HostName: host));

    /// <inheritdoc />
    public Task<LogPage> SearchAsync(LogQuery query, CancellationToken cancellationToken)
    {
        Queries.Add(query);

        var items = Records
            .Where(record => record.Timestamp >= query.From && record.Timestamp < query.To)
            .Where(record => query.Services is null || query.Services.Contains(record.ServiceName))
            .Where(record => query.MinimumSeverity is null || record.Severity >= query.MinimumSeverity)
            .Where(record => (query.Phrases ?? []).All(
                phrase => record.Body.Contains(phrase, StringComparison.OrdinalIgnoreCase)))
            .OrderByDescending(record => record.Timestamp)
            .Take(query.Limit)
            .Select(record => new StoredLogRecord(Records.IndexOf(record) + 1, record))
            .ToList();

        return Task.FromResult(new LogPage(items, null));
    }

    /// <inheritdoc />
    public Task<LogSummary> SummarizeAsync(LogQuery query, TimeSpan bucketSize, CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    /// <inheritdoc />
    public Task<IReadOnlyList<LogMessageGroup>> GroupMessagesAsync(
        LogQuery query,
        int limit,
        CancellationToken cancellationToken) =>
        throw new NotSupportedException();
}
