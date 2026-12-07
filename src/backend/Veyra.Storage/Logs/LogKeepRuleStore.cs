using Npgsql;
using Veyra.Core.LogKeeping;
using Veyra.Core.LogQueries;

namespace Veyra.Storage.Logs;

/// <summary>
/// Keeps the keep rules in <c>storage.log_keep_rule</c> (ADR 0060 section 7). The retention reads them before it drops
/// a day, so a save applies to the next day dropped.
/// </summary>
/// <param name="dataSource">The database.</param>
/// <param name="clock">The clock for the rules' times.</param>
internal sealed class LogKeepRuleStore(NpgsqlDataSource dataSource, TimeProvider clock) : ILogKeepRules
{
    /// <inheritdoc/>
    public async Task<IReadOnlyList<LogKeepRule>> ListAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "SELECT id, query, days FROM storage.log_keep_rule ORDER BY position");
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var rules = new List<LogKeepRule>();

        while (await reader.ReadAsync(cancellationToken))
        {
            rules.Add(new LogKeepRule(reader.GetGuid(0), reader.GetString(1), reader.GetInt32(2)));
        }

        return rules;
    }

    /// <inheritdoc/>
    public async Task SaveAsync(IReadOnlyList<LogKeepRule> rules, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(rules);

        var now = clock.GetUtcNow();

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        // A rule keeps the time it was made; the others go. The kept rows set aside their places first, so the unique
        // index never sees two rules at one place.
        await using (var clear = new NpgsqlCommand(
            "DELETE FROM storage.log_keep_rule WHERE NOT (id = ANY($1))",
            connection,
            transaction))
        {
            clear.Parameters.AddWithValue(rules.Select(rule => rule.Id).ToArray());
            await clear.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var aside = new NpgsqlCommand(
            "UPDATE storage.log_keep_rule SET position = -position - 1",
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
                INSERT INTO storage.log_keep_rule (id, position, query, grammar, days, created_at, updated_at)
                VALUES ($1, $2, $3, $4, $5, $6, $6)
                ON CONFLICT (id) DO UPDATE
                SET position = excluded.position, query = excluded.query, grammar = excluded.grammar,
                    days = excluded.days,
                    updated_at = CASE
                        WHEN log_keep_rule.query = excluded.query AND log_keep_rule.days = excluded.days
                        THEN log_keep_rule.updated_at ELSE excluded.updated_at END
                """,
                connection,
                transaction);
            upsert.Parameters.AddWithValue(rule.Id);
            upsert.Parameters.AddWithValue(index);
            upsert.Parameters.AddWithValue(rule.Query);
            upsert.Parameters.AddWithValue(LogQueryParser.GrammarVersion);
            upsert.Parameters.AddWithValue(rule.Days);
            upsert.Parameters.AddWithValue(now);
            await upsert.ExecuteNonQueryAsync(cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);
    }
}
