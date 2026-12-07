using Veyra.Core.LogKeeping;
using Veyra.Core.LogQueries;
using Veyra.Core.LogRules;
using Veyra.Core.Telemetry;

namespace Veyra.Storage.Logs;

/// <summary>
/// Stands in for <see cref="LogStore"/> when no connection string is configured, so Veyra can start and report the
/// problem through <c>/readyz</c> instead of failing at startup.
/// </summary>
internal sealed class UnconfiguredLogStore
    : ILogWriter,
    ILogSearch,
    ILogRates,
    ILogStorageUsage,
    IBlockEvents,
    IExceptionRecords,
    ILogQueryCosts,
    ILogRuleCounts,
    ILogIndexedProperties,
    ILogPropertyUses,
    ILogPropertyCatalog,
    ILogGroups,
    ILogKeepRules,
    ILogEventTypes
{
    /// <summary>Always fails: there is no database to read from.</summary>
    /// <param name="request">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never returns.</returns>
    /// <exception cref="InvalidOperationException">Always.</exception>
    public Task<LogEventTypeList?> ListAsync(LogEventTypeRequest request, CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to read from.</summary>
    /// <param name="request">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never returns.</returns>
    /// <exception cref="InvalidOperationException">Always.</exception>
    public Task<LogGroupSource?> SourceAsync(LogGroupRequest request, CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to read from.</summary>
    /// <param name="request">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never returns.</returns>
    /// <exception cref="InvalidOperationException">Always.</exception>
    public Task<LogGroupResult> GroupAsync(LogGroupRequest request, CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to read from.</summary>
    /// <param name="afterId">Ignored.</param>
    /// <param name="limit">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never completes successfully.</returns>
    /// <exception cref="InvalidOperationException">Always.</exception>
    public Task<IReadOnlyList<StoredLogRecord>> ReadExceptionsAfterAsync(
        long afterId,
        int limit,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to read from.</summary>
    /// <param name="block">Ignored.</param>
    /// <param name="eventName">Ignored.</param>
    /// <param name="since">Ignored.</param>
    /// <param name="until">Ignored.</param>
    /// <param name="limit">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never completes successfully.</returns>
    /// <exception cref="InvalidOperationException">Always.</exception>
    public Task<IReadOnlyList<LogRecord>> ListAsync(
        TelemetryBlock block,
        string eventName,
        DateTimeOffset since,
        DateTimeOffset until,
        int limit,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to count in.</summary>
    /// <param name="windowStart">Ignored.</param>
    /// <param name="windowEnd">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never completes successfully.</returns>
    /// <exception cref="InvalidOperationException">Always.</exception>
    public Task<IReadOnlyList<ServiceLogRate>> GetServiceRatesAsync(
        DateTimeOffset windowStart,
        DateTimeOffset windowEnd,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to measure.</summary>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never completes successfully.</returns>
    /// <exception cref="InvalidOperationException">Always.</exception>
    public Task<LogStorageUsage> GetUsageAsync(CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to write to.</summary>
    /// <param name="records">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never completes successfully.</returns>
    /// <exception cref="InvalidOperationException">Always.</exception>
    public Task WriteAsync(IReadOnlyList<LogRecord> records, CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to write to.</summary>
    /// <param name="records">Ignored.</param>
    /// <param name="ruleCounts">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never completes successfully.</returns>
    /// <exception cref="InvalidOperationException">Always.</exception>
    public Task WriteAsync(
        IReadOnlyList<LogRecord> records,
        IReadOnlyList<LogRuleCount> ruleCounts,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to search.</summary>
    /// <param name="query">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never completes successfully.</returns>
    /// <exception cref="InvalidOperationException">Always.</exception>
    public Task<LogPage> SearchAsync(LogQuery query, CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to count in.</summary>
    /// <param name="query">Ignored.</param>
    /// <param name="bucketSize">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never completes successfully.</returns>
    /// <exception cref="InvalidOperationException">Always.</exception>
    public Task<LogSummary> SummarizeAsync(LogQuery query, TimeSpan bucketSize, CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to measure a query in.</summary>
    /// <param name="query">Ignored.</param>
    /// <param name="use">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never returns.</returns>
    public Task<LogQueryCost> MeasureAsync(LogQuery query, LogQueryUse use, CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Nothing is indexed without a database.</summary>
    /// <param name="since">Ignored.</param>
    /// <param name="until">Ignored.</param>
    /// <returns>No property.</returns>
    public IReadOnlyDictionary<string, LogPropertyKind> ReadyFor(DateTimeOffset since, DateTimeOffset until) =>
        new Dictionary<string, LogPropertyKind>(StringComparer.Ordinal);

    /// <summary>Nothing is chosen without a database.</summary>
    public IReadOnlyList<LogChosenProperty> Chosen => [];

    /// <summary>Nothing is chosen without a database.</summary>
    /// <param name="name">The property.</param>
    /// <param name="since">Ignored.</param>
    /// <param name="until">Ignored.</param>
    /// <returns>Not yet searched enough.</returns>
    public LogPropertyStanding StandingOf(string name, DateTimeOffset since, DateTimeOffset until) =>
        new(name, LogPropertyState.NotYet, null, 0, 0, 0);

    /// <summary>Always fails: there is no database to read from.</summary>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never returns.</returns>
    public Task<LogPropertyReadout> ReadAsync(CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to write to.</summary>
    /// <param name="name">Ignored.</param>
    /// <param name="kind">Ignored.</param>
    /// <param name="by">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never returns.</returns>
    public Task<LogPropertyChange> PinAsync(
        string name,
        LogPropertyKind kind,
        string by,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to write to.</summary>
    /// <param name="name">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never returns.</returns>
    public Task<bool> UnpinAsync(string name, CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to write to.</summary>
    /// <param name="name">Ignored.</param>
    /// <param name="by">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never returns.</returns>
    public Task<bool> ForbidAsync(string name, string by, CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to write to.</summary>
    /// <param name="name">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never returns.</returns>
    public Task<bool> AllowAsync(string name, CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Nothing is recorded without a database: queries fail before they are measured.</summary>
    /// <param name="condition">Ignored.</param>
    /// <param name="checkedRecords">Ignored.</param>
    /// <param name="refused">Ignored.</param>
    public void Record(LogQueryNode condition, long checkedRecords, bool refused)
    {
    }

    /// <summary>Always fails: there is no database to read from.</summary>
    /// <param name="window">Ignored.</param>
    /// <param name="prefix">Ignored.</param>
    /// <param name="limit">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never returns.</returns>
    public Task<IReadOnlyList<LogSuggestion>> NamesAsync(
        LogQuery window,
        string prefix,
        int limit,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to read from.</summary>
    /// <param name="window">Ignored.</param>
    /// <param name="name">Ignored.</param>
    /// <param name="prefix">Ignored.</param>
    /// <param name="limit">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never returns.</returns>
    public Task<IReadOnlyList<LogSuggestion>> ValuesAsync(
        LogQuery window,
        string name,
        string prefix,
        int limit,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to count in.</summary>
    /// <param name="query">Ignored.</param>
    /// <param name="limit">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never completes successfully.</returns>
    /// <exception cref="InvalidOperationException">Always.</exception>
    public Task<IReadOnlyList<LogMessageGroup>> GroupMessagesAsync(
        LogQuery query,
        int limit,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to read.</summary>
    /// <param name="windows">Ignored.</param>
    /// <param name="now">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never completes successfully.</returns>
    /// <exception cref="InvalidOperationException">Always.</exception>
    public Task<IReadOnlyDictionary<Guid, long>> SumAsync(
        IReadOnlyList<LogRuleWindow> windows,
        DateTimeOffset now,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Always fails: there is no database to read.</summary>
    /// <param name="rule">Ignored.</param>
    /// <param name="since">Ignored.</param>
    /// <param name="until">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never completes successfully.</returns>
    /// <exception cref="InvalidOperationException">Always.</exception>
    public Task<IReadOnlyList<LogRuleMinute>> MinutesAsync(
        Guid rule,
        DateTimeOffset since,
        DateTimeOffset until,
        CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);

    /// <summary>Without a database there are no keep rules.</summary>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>No rules.</returns>
    Task<IReadOnlyList<LogKeepRule>> ILogKeepRules.ListAsync(CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<LogKeepRule>>([]);

    /// <summary>Always fails: there is no database to keep the rules in.</summary>
    /// <param name="rules">Ignored.</param>
    /// <param name="cancellationToken">Ignored.</param>
    /// <returns>Never completes successfully.</returns>
    /// <exception cref="InvalidOperationException">Always.</exception>
    public Task SaveAsync(IReadOnlyList<LogKeepRule> rules, CancellationToken cancellationToken) =>
        throw new InvalidOperationException(StorageHealthCheck.NotConfiguredMessage);
}
