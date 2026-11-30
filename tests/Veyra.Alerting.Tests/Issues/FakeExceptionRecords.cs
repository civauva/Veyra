using Veyra.Core.Telemetry;

namespace Veyra.Alerting.Tests.Issues;

/// <summary>Stored records with an exception, read by ID after a bookmark as Storage reads them.</summary>
internal sealed class FakeExceptionRecords : IExceptionRecords
{
    private long _nextId = 1;

    /// <summary>The records, by ID.</summary>
    public List<StoredLogRecord> Records { get; } = [];

    /// <summary>Stores an error of a service, as a sender's caught exception arrives.</summary>
    /// <param name="at">When it happened.</param>
    /// <param name="type">The exception's type.</param>
    /// <param name="function">The function it was caught in.</param>
    /// <param name="user">The user it reached, or null.</param>
    /// <param name="route">The route it happened on, or null.</param>
    /// <param name="version">The release, or null.</param>
    /// <param name="service">The service.</param>
    /// <param name="environment">The environment.</param>
    /// <returns>The stored record's ID.</returns>
    public long Add(
        DateTimeOffset at,
        string type = "System.TimeoutException",
        string function = "PspClient.Authorize",
        string? user = null,
        string? route = null,
        string? version = null,
        string service = "shop-api",
        string environment = "production")
    {
        var attributes = new Dictionary<string, string>
        {
            ["exception.type"] = type,
            ["exception.message"] = "The PSP did not answer within 1500 ms",
            ["code.function.name"] = function,
        };

        if (user is not null)
        {
            attributes["enduser.id"] = user;
        }

        if (route is not null)
        {
            attributes["http.route"] = route;
        }

        var resource = new Dictionary<string, string> { ["service.name"] = service };

        if (version is not null)
        {
            resource["service.version"] = version;
        }

        var id = _nextId++;
        Records.Add(new StoredLogRecord(
            id,
            new LogRecord(at, at, LogSeverity.Error, "Error", "Payment failed", service, environment, null, null,
                attributes, resource)));

        return id;
    }

    /// <inheritdoc />
    public Task<IReadOnlyList<StoredLogRecord>> ReadExceptionsAfterAsync(
        long afterId,
        int limit,
        CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<StoredLogRecord>>(
            Records.Where(record => record.Id > afterId).OrderBy(record => record.Id).Take(limit).ToList());
}
