using System.Globalization;
using Microsoft.Extensions.Options;
using Npgsql;
using Veyra.Core.Flow;

namespace Veyra.Storage.Flow;

/// <summary>
/// Reads the database's and the traces' sizes from PostgreSQL's catalog (ADR 0045). Summing every file of a large
/// database takes a moment, so the answer is kept for a minute and the Data flow screen, asking every few seconds,
/// stays instant.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
/// <param name="options">The storage settings, for the traces' retention.</param>
/// <param name="clock">The clock that ages the kept answer.</param>
internal sealed class StorageSizeStore(
    NpgsqlDataSource dataSource,
    IOptionsMonitor<StorageOptions> options,
    TimeProvider clock) : IStorageSizes, IDisposable
{
    private static readonly TimeSpan _keepFor = TimeSpan.FromMinutes(1);

    private readonly SemaphoreSlim _reading = new(1, 1);

    private (DateTimeOffset At, StorageSizes Sizes)? _kept;

    /// <inheritdoc/>
    public async Task<StorageSizes> GetAsync(CancellationToken cancellationToken)
    {
        if (Fresh() is { } fresh)
        {
            return fresh;
        }

        await _reading.WaitAsync(cancellationToken);

        try
        {
            if (Fresh() is { } readMeanwhile)
            {
                return readMeanwhile;
            }

            await using var command = dataSource.CreateCommand(
                """
                SELECT current_database(),
                       pg_database_size(current_database()),
                       coalesce((
                           SELECT sum(pg_total_relation_size(part.inhrelid))
                           FROM pg_inherits part
                           WHERE part.inhparent = 'storage.span'::regclass), 0)
                """);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            await reader.ReadAsync(cancellationToken);

            var sizes = new StorageSizes(
                reader.GetString(0),
                reader.GetInt64(1),
                Convert.ToInt64(reader.GetValue(2), CultureInfo.InvariantCulture),
                options.CurrentValue.TraceRetentionDays);
            _kept = (clock.GetUtcNow(), sizes);

            return sizes;
        }
        finally
        {
            _reading.Release();
        }
    }

    /// <inheritdoc/>
    public void Dispose() => _reading.Dispose();

    private StorageSizes? Fresh() =>
        _kept is { } kept && clock.GetUtcNow() - kept.At < _keepFor
            ? kept.Sizes with { TraceRetentionDays = options.CurrentValue.TraceRetentionDays }
            : null;
}
