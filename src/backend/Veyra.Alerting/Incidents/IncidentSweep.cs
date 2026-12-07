using Npgsql;
using Veyra.Alerting.Notifications;

namespace Veyra.Alerting.Incidents;

/// <summary>
/// What changes about incidents with time alone (ADR 0064): a quiet incident resolves once its quiet period has passed,
/// and a Critical incident nobody acknowledged is sent again. The dispatcher runs it before it sends, so what it queues
/// goes out in the same run.
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
/// <param name="grouping">The incident settings with the quiet period; the defaults when null.</param>
internal sealed class IncidentSweep(NpgsqlDataSource dataSource, IncidentGrouping? grouping = null)
{
    private readonly IncidentGrouping _grouping = grouping ?? IncidentGrouping.Alone;

    /// <summary>
    /// Resolves the quiet incidents whose quiet period ended, then queues the reminders that are due, each incident in
    /// its own transaction, so one that fails holds up no other.
    /// </summary>
    /// <param name="now">The current time.</param>
    /// <param name="cancellationToken">Cancels the run when Veyra stops.</param>
    /// <returns>How many incidents resolved and how many reminders were queued.</returns>
    public async Task<IncidentSweepResult> RunAsync(DateTimeOffset now, CancellationToken cancellationToken)
    {
        var quiet = _grouping.QuietPeriod;
        var resolved = 0;
        var reminded = 0;

        // The partial index of quiet incidents finds the few whose period ended.
        foreach (var id in await ListAsync(
            "SELECT id FROM alerting.incident WHERE quiet_since IS NOT NULL AND quiet_since + $2 <= $1",
            cancellationToken,
            now,
            quiet))
        {
            if (await InTransactionAsync(
                    transaction => IncidentStore.ResolveQuietAsync(transaction, id, now, quiet, cancellationToken),
                    cancellationToken))
            {
                resolved++;
            }
        }

        // Few incidents are open and Critical at once; the outbox decides per channel whether one is due.
        foreach (var id in await ListAsync(
            "SELECT id FROM alerting.incident WHERE state = 'open' AND severity = 3 AND quiet_since IS NULL",
            cancellationToken))
        {
            reminded += await InTransactionAsync(
                async transaction =>
                {
                    // Held to the end, so an acknowledgement at the same moment either comes first and stops the
                    // reminder, or comes after and skips it.
                    await using (var command = new NpgsqlCommand(
                        "SELECT 1 FROM alerting.incident WHERE id = $1 FOR UPDATE",
                        transaction.Connection,
                        transaction))
                    {
                        command.Parameters.AddWithValue(id);
                        await command.ExecuteNonQueryAsync(cancellationToken);
                    }

                    return await IncidentOutbox.RemindersAsync(transaction, id, now, cancellationToken);
                },
                cancellationToken);
        }

        return new IncidentSweepResult(resolved, reminded);
    }

    private async Task<List<Guid>> ListAsync(string sql, CancellationToken cancellationToken, params object[] values)
    {
        await using var command = dataSource.CreateCommand(sql);

        foreach (var value in values)
        {
            command.Parameters.AddWithValue(value);
        }

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var ids = new List<Guid>();

        while (await reader.ReadAsync(cancellationToken))
        {
            ids.Add(reader.GetGuid(0));
        }

        return ids;
    }

    private async Task<T> InTransactionAsync<T>(
        Func<NpgsqlTransaction, Task<T>> work,
        CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        var result = await work(transaction);

        await transaction.CommitAsync(cancellationToken);

        return result;
    }
}
