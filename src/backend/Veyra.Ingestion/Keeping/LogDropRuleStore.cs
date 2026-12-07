using Npgsql;
using Veyra.Core.LogKeeping;
using Veyra.Core.LogQueries;

namespace Veyra.Ingestion.Keeping;

/// <summary>
/// Keeps the drop rules in <c>ingestion.drop_rule</c> (ADR 0060 section 7) and the filter compiled from them, which the
/// pipeline reads for every request. A save compiles the filter at once; the loader reads the rules at start.
/// </summary>
/// <param name="dataSource">The database; without one there are no rules and none can be saved.</param>
/// <param name="clock">The clock for the rules' times.</param>
internal sealed class LogDropRuleStore(NpgsqlDataSource? dataSource, TimeProvider clock) : ILogDropRules
{
    private volatile LogDropFilter _filter = LogDropFilter.None;

    /// <summary>The filter of the rules that are on, as last read or saved.</summary>
    public LogDropFilter Filter => _filter;

    /// <inheritdoc/>
    public async Task<IReadOnlyList<LogDropRule>> ListAsync(CancellationToken cancellationToken)
    {
        if (dataSource is null)
        {
            return [];
        }

        await using var command = dataSource.CreateCommand(
            "SELECT id, query, enabled FROM ingestion.drop_rule ORDER BY position");
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var rules = new List<LogDropRule>();

        while (await reader.ReadAsync(cancellationToken))
        {
            rules.Add(new LogDropRule(reader.GetGuid(0), reader.GetString(1), reader.GetBoolean(2)));
        }

        return rules;
    }

    /// <inheritdoc/>
    public async Task SaveAsync(IReadOnlyList<LogDropRule> rules, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(rules);

        if (dataSource is null)
        {
            throw new InvalidOperationException("Drop rules need the database, which is not configured.");
        }

        var now = clock.GetUtcNow();

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        // A rule keeps the time it was made; the others go. Positions are written after the old ones are cleared, so
        // the unique index never sees two rules at one place.
        await using (var clear = new NpgsqlCommand(
            "DELETE FROM ingestion.drop_rule WHERE NOT (id = ANY($1))",
            connection,
            transaction))
        {
            clear.Parameters.AddWithValue(rules.Select(rule => rule.Id).ToArray());
            await clear.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var aside = new NpgsqlCommand(
            "UPDATE ingestion.drop_rule SET position = -position - 1",
            connection,
            transaction))
        {
            await aside.ExecuteNonQueryAsync(cancellationToken);
        }

        for (var index = 0; index < rules.Count; index++)
        {
            var rule = rules[index];

            await using var upsert = new NpgsqlCommand(
                """
                INSERT INTO ingestion.drop_rule (id, position, query, grammar, enabled, created_at, updated_at)
                VALUES ($1, $2, $3, $4, $5, $6, $6)
                ON CONFLICT (id) DO UPDATE
                SET position = excluded.position, query = excluded.query, grammar = excluded.grammar,
                    enabled = excluded.enabled,
                    updated_at = CASE
                        WHEN drop_rule.query = excluded.query AND drop_rule.enabled = excluded.enabled
                        THEN drop_rule.updated_at ELSE excluded.updated_at END
                """,
                connection,
                transaction);
            upsert.Parameters.AddWithValue(rule.Id);
            upsert.Parameters.AddWithValue(index);
            upsert.Parameters.AddWithValue(rule.Query);
            upsert.Parameters.AddWithValue(LogQueryParser.GrammarVersion);
            upsert.Parameters.AddWithValue(rule.Enabled);
            upsert.Parameters.AddWithValue(now);
            await upsert.ExecuteNonQueryAsync(cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);

        Apply(rules);
    }

    /// <summary>Reads the rules and compiles them, at start and when the database comes back.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>A task that completes when the filter is current.</returns>
    public async Task LoadAsync(CancellationToken cancellationToken)
    {
        Apply(await ListAsync(cancellationToken));
    }

    /// <summary>Compiles the rules into the filter the pipeline reads from the next request on.</summary>
    /// <param name="rules">The rules, in order.</param>
    internal void Apply(IReadOnlyList<LogDropRule> rules) => _filter = LogDropFilter.Compile(rules);
}
