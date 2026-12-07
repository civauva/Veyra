using Npgsql;
using Veyra.Core.Alerts;
using Veyra.Core.LogQueries;

namespace Veyra.Alerting.LogRules;

/// <summary>
/// Keeps the alert rules on log queries in <c>alerting.log_rule</c> and their channels in
/// <c>alerting.log_rule_channel</c> (ADR 0060 section 5).
/// </summary>
/// <param name="dataSource">The database.</param>
internal sealed class LogRuleStore(NpgsqlDataSource dataSource)
{
    // ReadAsync reads them in this order.
    private const string _columns =
        """
        id, name, query, version, version_since, environment, block_kind, block_name, window_seconds, comparison,
        threshold, severity, meaning, fix, enabled, created_at, created_by, updated_at, updated_by,
        ARRAY(SELECT channel_id FROM alerting.log_rule_channel AS own WHERE own.rule_id = log_rule.id
              ORDER BY channel_id)
        """;

    private const string _insert =
        """
        INSERT INTO alerting.log_rule
            (id, name, query, grammar, version, version_since, environment, block_kind, block_name, window_seconds,
             comparison, threshold, severity, meaning, fix, enabled, created_at, created_by, updated_at, updated_by)
        VALUES ($1, $2, $3, $4, 1, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $5, $16, $5, $16)
        """;

    // A changed query or environment counts under a new version from now; anything else keeps the version.
    private const string _update =
        """
        UPDATE alerting.log_rule
        SET version = CASE WHEN query = $3 AND environment IS NOT DISTINCT FROM $6 THEN version ELSE version + 1 END,
            version_since = CASE WHEN query = $3 AND environment IS NOT DISTINCT FROM $6 THEN version_since ELSE $5 END,
            name = $2, query = $3, grammar = $4, environment = $6, block_kind = $7, block_name = $8,
            window_seconds = $9, comparison = $10, threshold = $11, severity = $12, meaning = $13, fix = $14,
            enabled = $15, updated_at = $5, updated_by = $16
        WHERE id = $1
        """;

    /// <summary>Lists every rule, by name.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The rules.</returns>
    public async Task<IReadOnlyList<LogRule>> ListAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            $"SELECT {_columns} FROM alerting.log_rule ORDER BY lower(name), id");

        return await ReadAsync(command, cancellationToken);
    }

    /// <summary>Finds one rule.</summary>
    /// <param name="id">Its ID.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The rule, or null when there is none.</returns>
    public async Task<LogRule?> FindAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand($"SELECT {_columns} FROM alerting.log_rule WHERE id = $1");
        command.Parameters.AddWithValue(id);

        return (await ReadAsync(command, cancellationToken)).SingleOrDefault();
    }

    /// <summary>Counts the rules, to keep within the most a server may have.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>How many there are.</returns>
    public async Task<int> CountAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand("SELECT count(*)::integer FROM alerting.log_rule");

        return (int)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    /// <summary>Saves a new rule as version 1 of its query.</summary>
    /// <param name="draft">The rule, validated.</param>
    /// <param name="now">When it is saved.</param>
    /// <param name="by">Who saves it.</param>
    /// <param name="cancellationToken">Cancels the save.</param>
    /// <returns>The saved rule.</returns>
    /// <exception cref="AlertingConflictException">Another rule has the name, whatever its case.</exception>
    /// <exception cref="AlertingValidationException">A channel it names does not exist.</exception>
    public async Task<LogRule> CreateAsync(
        LogRuleDraft draft,
        DateTimeOffset now,
        string by,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(draft);

        var id = Guid.CreateVersion7(now);

        await SaveAsync(_insert, id, draft, now, by, cancellationToken);

        return (await FindAsync(id, cancellationToken))!;
    }

    /// <summary>Saves a changed rule; a changed query or environment starts a new version.</summary>
    /// <param name="id">The rule's ID.</param>
    /// <param name="draft">The rule as it should be, validated.</param>
    /// <param name="now">When it is saved.</param>
    /// <param name="by">Who saves it.</param>
    /// <param name="cancellationToken">Cancels the save.</param>
    /// <returns>The saved rule, or null when there is no such rule.</returns>
    /// <exception cref="AlertingConflictException">Another rule has the name, whatever its case.</exception>
    /// <exception cref="AlertingValidationException">A channel it names does not exist.</exception>
    public async Task<LogRule?> UpdateAsync(
        Guid id,
        LogRuleDraft draft,
        DateTimeOffset now,
        string by,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(draft);

        return await SaveAsync(_update, id, draft, now, by, cancellationToken)
            ? await FindAsync(id, cancellationToken)
            : null;
    }

    /// <summary>Deletes a rule and its channels; its open alerts resolve at the next check.</summary>
    /// <param name="id">The rule's ID.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns>True when the rule existed.</returns>
    public async Task<bool> DeleteAsync(Guid id, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand("DELETE FROM alerting.log_rule WHERE id = $1");
        command.Parameters.AddWithValue(id);

        return await command.ExecuteNonQueryAsync(cancellationToken) == 1;
    }

    // The rule and its channels in one transaction, so a rule never sends to half of what was chosen.
    private async Task<bool> SaveAsync(
        string sql,
        Guid id,
        LogRuleDraft draft,
        DateTimeOffset now,
        string by,
        CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        try
        {
            await using (var command = new NpgsqlCommand(sql, connection, transaction))
            {
                command.Parameters.AddWithValue(id);
                command.Parameters.AddWithValue(draft.Name);
                command.Parameters.AddWithValue(draft.Query);
                command.Parameters.AddWithValue(LogQueryParser.GrammarVersion);
                command.Parameters.AddWithValue(now);
                command.Parameters.AddWithValue((object?)draft.Environment ?? DBNull.Value);
                command.Parameters.AddWithValue(draft.Subject.KindName);
                command.Parameters.AddWithValue(draft.Subject.Name);
                command.Parameters.AddWithValue((int)draft.Window.TotalSeconds);
                command.Parameters.AddWithValue((short)draft.Comparison);
                command.Parameters.AddWithValue(draft.Threshold);
                command.Parameters.AddWithValue((short)draft.Severity);
                command.Parameters.AddWithValue(draft.Meaning);
                command.Parameters.AddWithValue(draft.Fix);
                command.Parameters.AddWithValue(draft.Enabled);
                command.Parameters.AddWithValue(by);

                if (await command.ExecuteNonQueryAsync(cancellationToken) == 0)
                {
                    return false;
                }
            }

            await using (var command = new NpgsqlCommand(
                "DELETE FROM alerting.log_rule_channel WHERE rule_id = $1",
                connection,
                transaction))
            {
                command.Parameters.AddWithValue(id);
                await command.ExecuteNonQueryAsync(cancellationToken);
            }

            await using (var command = new NpgsqlCommand(
                "INSERT INTO alerting.log_rule_channel (rule_id, channel_id) SELECT $1, unnest($2::uuid[])",
                connection,
                transaction))
            {
                command.Parameters.AddWithValue(id);
                command.Parameters.AddWithValue(draft.Channels.ToArray());
                await command.ExecuteNonQueryAsync(cancellationToken);
            }

            await transaction.CommitAsync(cancellationToken);

            return true;
        }
        catch (PostgresException exception) when (exception.SqlState == PostgresErrorCodes.UniqueViolation)
        {
            throw new AlertingConflictException($"A rule named \"{draft.Name}\" exists already.", exception);
        }
        catch (PostgresException exception) when (exception.SqlState == PostgresErrorCodes.ForeignKeyViolation)
        {
            throw new AlertingValidationException(
                "A channel the rule sends to no longer exists; choose its channels again.",
                exception);
        }
    }

    private static async Task<IReadOnlyList<LogRule>> ReadAsync(
        NpgsqlCommand command,
        CancellationToken cancellationToken)
    {
        var rules = new List<LogRule>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        while (await reader.ReadAsync(cancellationToken))
        {
            // The table allows only services and hosts.
            var kind = AlertSubject.TryParseKind(reader.GetString(6), out var parsed) ? parsed : AlertBlockKind.Service;

            rules.Add(new LogRule(
                Id: reader.GetGuid(0),
                Name: reader.GetString(1),
                Query: reader.GetString(2),
                Version: reader.GetInt32(3),
                VersionSince: reader.GetFieldValue<DateTimeOffset>(4),
                Environment: reader.IsDBNull(5) ? null : reader.GetString(5),
                Subject: new AlertSubject(kind, reader.GetString(7)),
                Window: TimeSpan.FromSeconds(reader.GetInt32(8)),
                Comparison: (LogRuleComparison)reader.GetInt16(9),
                Threshold: reader.GetInt64(10),
                Severity: (AlertSeverity)reader.GetInt16(11),
                Meaning: reader.GetString(12),
                Fix: reader.GetString(13),
                Enabled: reader.GetBoolean(14),
                Channels: reader.GetFieldValue<Guid[]>(19),
                CreatedAt: reader.GetFieldValue<DateTimeOffset>(15),
                CreatedBy: reader.GetString(16),
                UpdatedAt: reader.GetFieldValue<DateTimeOffset>(17),
                UpdatedBy: reader.GetString(18)));
        }

        return rules;
    }
}
