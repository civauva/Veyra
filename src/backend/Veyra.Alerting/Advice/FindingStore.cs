using Npgsql;
using NpgsqlTypes;
using Veyra.Alerting.Alerts;
using Veyra.Core.Advice;
using Veyra.Core.Alerts;

namespace Veyra.Alerting.Advice;

/// <summary>
/// Writes the stored findings in the alerting schema (VEY-208, ADR 0067): one row a source, block, and key, from the
/// first read that found it to the latest, gone when a read of its block no longer finds it.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class FindingStore(NpgsqlDataSource dataSource) : IFindingWriter
{
    /// <summary>How long a finding is kept after it went, as long as resolved alerts and N+1 findings are.</summary>
    public static readonly TimeSpan Kept = TimeSpan.FromDays(90);

    private const string _upsert = """
        INSERT INTO alerting.finding
            (source, environment, block_kind, block_name, key, part, title, why, fix, script, severity, impact, link,
             first_seen, last_seen)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $14)
        ON CONFLICT (source, environment, block_kind, block_name, key) DO UPDATE SET
            part = excluded.part,
            title = excluded.title,
            why = excluded.why,
            fix = excluded.fix,
            script = excluded.script,
            severity = excluded.severity,
            impact = excluded.impact,
            link = excluded.link,
            last_seen = excluded.last_seen,
            came_back_at = CASE WHEN finding.gone_at IS NULL THEN finding.came_back_at ELSE excluded.last_seen END,
            gone_at = NULL
        """;

    // The block's findings of the source that the read did not find again are gone from its time.
    private const string _gone = """
        UPDATE alerting.finding SET gone_at = $5
        WHERE source = $1 AND environment = $2 AND block_kind = $3 AND block_name = $4 AND gone_at IS NULL
          AND NOT (key = ANY($6))
        """;

    /// <inheritdoc />
    /// <exception cref="ArgumentException">The source is not one of the <see cref="FindingSources"/>.</exception>
    public async Task ReplaceAsync(FindingSet found, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(found);

        if (!FindingSources.IsSource(found.Source))
        {
            throw new ArgumentException($"'{found.Source}' is not a source of findings.", nameof(found));
        }

        var environment = found.Environment ?? string.Empty;
        var kind = AlertSubject.KindNameOf(found.Kind);

        // A key the read found twice counts once, as its first.
        var findings = found.Findings
            .Where(finding => finding.Key.Length is > 0 and <= FoundFinding.MaxKey)
            .DistinctBy(finding => finding.Key, StringComparer.Ordinal)
            .ToList();

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using var batch = new NpgsqlBatch(connection, transaction);

        foreach (var finding in findings)
        {
            batch.BatchCommands.Add(Command(
                _upsert,
                found.Source,
                environment,
                kind,
                found.Name,
                finding.Key,
                Nullable(finding.Part),
                finding.Title,
                finding.Why,
                finding.Fix,
                Nullable(finding.Script),
                finding.Severity >= AlertSeverity.Warning ? "warning" : "advice",
                finding.Impact is { } impact ? Math.Clamp(impact, 0, 1) : DBNull.Value,
                finding.Link,
                found.At));
        }

        var gone = Command(_gone, found.Source, environment, kind, found.Name, found.At);
        gone.Parameters.Add(new NpgsqlParameter<string[]>
        {
            TypedValue = [.. findings.Select(finding => finding.Key)],
            NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Text,
        });
        batch.BatchCommands.Add(gone);

        await batch.ExecuteNonQueryAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
    }

    /// <summary>Deletes the findings that went before a time; those still found are never deleted.</summary>
    /// <param name="before">Findings gone before this are deleted.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns>How many were deleted.</returns>
    public async Task<int> DeleteGoneBeforeAsync(DateTimeOffset before, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "DELETE FROM alerting.finding WHERE gone_at IS NOT NULL AND gone_at < $1");
        command.Parameters.Add(new NpgsqlParameter { Value = before });

        return await command.ExecuteNonQueryAsync(cancellationToken);
    }

    private static object Nullable(string? value) => value is null ? DBNull.Value : value;

    private static NpgsqlBatchCommand Command(string sql, params object[] values)
    {
        var command = new NpgsqlBatchCommand(sql);

        foreach (var value in values)
        {
            command.Parameters.Add(new NpgsqlParameter { Value = value });
        }

        return command;
    }
}
