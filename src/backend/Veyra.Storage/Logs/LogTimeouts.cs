using System.Globalization;
using Npgsql;
using Veyra.Core.LogQueries;

namespace Veyra.Storage.Logs;

/// <summary>
/// The safety net of a log query with a condition (ADR 0060, section 3): its statements stop after
/// <see cref="LogQueryTimeoutException.Limit"/>, so a wrong estimate cannot hold a connection.
/// </summary>
internal static class LogTimeouts
{
    /// <summary>Limits the statements of a connection, or only of its open transaction.</summary>
    /// <remarks>
    /// Without a transaction the limit holds for the session; Npgsql resets a pooled connection's session when it is
    /// closed, so the next user of the connection has the default again. The tests prove it.
    /// </remarks>
    /// <param name="connection">The open connection.</param>
    /// <param name="transaction">The open transaction, to limit only it, or <see langword="null"/>.</param>
    /// <param name="cancellationToken">Cancels the change.</param>
    /// <returns>A task that completes when the limit is in place.</returns>
    public static async Task LimitAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction? transaction,
        CancellationToken cancellationToken)
    {
        await using var command = new NpgsqlCommand(
            "SELECT set_config('statement_timeout', $1, $2)",
            connection,
            transaction);
        command.Parameters.AddWithValue(
            ((long)LogQueryTimeoutException.Limit.TotalMilliseconds).ToString(CultureInfo.InvariantCulture));
        command.Parameters.AddWithValue(transaction is not null);
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>
    /// Runs a read, and reports a statement the limit stopped as a <see cref="LogQueryTimeoutException"/>.
    /// </summary>
    /// <typeparam name="T">What the read returns.</typeparam>
    /// <param name="read">The read.</param>
    /// <param name="cancellationToken">The caller's token: a cancelled request is not a timeout.</param>
    /// <returns>What the read returned.</returns>
    public static async Task<T> GuardAsync<T>(Func<Task<T>> read, CancellationToken cancellationToken)
    {
        try
        {
            return await read();
        }
        catch (PostgresException exception)
            when (exception.SqlState == PostgresErrorCodes.QueryCanceled && !cancellationToken.IsCancellationRequested)
        {
            var seconds = LogQueryTimeoutException.Limit.TotalSeconds;

            throw new LogQueryTimeoutException(
                FormattableString.Invariant($"The log query ran longer than {seconds} seconds and was stopped."),
                exception);
        }
    }
}
