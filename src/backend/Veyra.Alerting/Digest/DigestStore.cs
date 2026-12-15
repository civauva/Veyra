using Npgsql;
using NpgsqlTypes;
using Veyra.Alerting.Notifications;

namespace Veyra.Alerting.Digest;

/// <summary>
/// Keeps weekly digests and their deliveries in <c>alerting.digest</c> and <c>alerting.digest_delivery</c> (ADR 0037).
/// Deliveries are claimed, sent, and settled as alert deliveries are (ADR 0009).
/// </summary>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class DigestStore(NpgsqlDataSource dataSource)
{
    /// <summary>
    /// Whether any shared channel that is on receives the digest, so it is worth building. A person's own channel
    /// never does (ADR 0065).
    /// </summary>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns><see langword="true"/> when one does.</returns>
    public async Task<bool> WantedAsync(CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT EXISTS (
                SELECT 1 FROM alerting.channel
                WHERE enabled AND kind = 2 AND send_digest AND owner_user_id IS NULL)
            """);

        return (bool)(await command.ExecuteScalarAsync(cancellationToken))!;
    }

    /// <summary>Returns the digest of a week.</summary>
    /// <param name="weekEnd">The end of the week.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The digest, or <see langword="null"/> when it was not built.</returns>
    public async Task<WeeklyDigest?> GetAsync(DateTimeOffset weekEnd, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            "SELECT week_start, week_end, subject, body FROM alerting.digest WHERE week_end = $1");
        command.Parameters.AddWithValue(weekEnd);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        return await reader.ReadAsync(cancellationToken)
            ? new WeeklyDigest(
                new DigestWeek(reader.GetFieldValue<DateTimeOffset>(0), reader.GetFieldValue<DateTimeOffset>(1)),
                reader.GetString(2),
                reader.GetString(3))
            : null;
    }

    /// <summary>
    /// Stores a week's digest and queues it for every email channel that is on and receives it, in one statement.
    /// </summary>
    /// <remarks>
    /// A digest already stored for the week is kept and nothing is queued, so two Veyra instances that build the same
    /// week send it once.
    /// </remarks>
    /// <param name="digest">The digest.</param>
    /// <param name="now">The current time: when it was built, and when its deliveries are first due.</param>
    /// <param name="cancellationToken">Cancels the insert.</param>
    /// <returns>How many deliveries were queued; 0 when the week's digest was there already.</returns>
    public async Task<int> QueueAsync(WeeklyDigest digest, DateTimeOffset now, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(digest);

        await using var command = dataSource.CreateCommand(
            """
            WITH digest AS (
                INSERT INTO alerting.digest (week_end, week_start, subject, body, created_at)
                VALUES ($1, $2, $3, $4, $5)
                ON CONFLICT (week_end) DO NOTHING
                RETURNING week_end)
            INSERT INTO alerting.digest_delivery (week_end, channel_id, next_attempt_at)
            SELECT digest.week_end, c.id, $5
            FROM digest, alerting.channel c
            WHERE c.enabled AND c.kind = 2 AND c.send_digest AND c.owner_user_id IS NULL
            """);
        command.Parameters.AddWithValue(digest.Week.To);
        command.Parameters.AddWithValue(digest.Week.From);
        command.Parameters.AddWithValue(digest.Subject);
        command.Parameters.AddWithValue(digest.Body);
        command.Parameters.AddWithValue(now);

        return await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>
    /// Claims the digest deliveries that are due, oldest first, as alert deliveries are claimed: each counts one more
    /// try and is leased until <paramref name="leaseUntil"/>, so a crash during sending only delays it.
    /// </summary>
    /// <param name="now">The current time.</param>
    /// <param name="limit">The most deliveries to claim.</param>
    /// <param name="leaseUntil">When a claimed delivery becomes due again if it is never settled.</param>
    /// <param name="cancellationToken">Cancels the claim.</param>
    /// <returns>The claimed deliveries.</returns>
    public async Task<IReadOnlyList<DueDigest>> ClaimDueAsync(
        DateTimeOffset now,
        int limit,
        DateTimeOffset leaseUntil,
        CancellationToken cancellationToken)
    {
        // A digest whose send never ends is failed for good after as many claims as a message (VEY-247).
        await using (var giveUp = dataSource.CreateCommand(
            """
            UPDATE alerting.digest_delivery
            SET state = 2, last_attempt_at = $1, last_error = $3
            WHERE state = 0 AND next_attempt_at <= $1 AND attempts >= $2
            """))
        {
            giveUp.Parameters.AddWithValue(now);
            giveUp.Parameters.AddWithValue(DeliveryStore.MaxAttempts);
            giveUp.Parameters.AddWithValue(DeliveryStore.TooManyAttempts);
            await giveUp.ExecuteNonQueryAsync(cancellationToken);
        }

        await using var command = dataSource.CreateCommand(
            """
            WITH claimed AS (
                UPDATE alerting.digest_delivery
                SET attempts = attempts + 1, next_attempt_at = $3
                WHERE id IN (
                    SELECT id FROM alerting.digest_delivery
                    WHERE state = 0 AND next_attempt_at <= $1
                    ORDER BY next_attempt_at, id
                    LIMIT $2
                    FOR UPDATE SKIP LOCKED)
                RETURNING id, attempts, week_end, channel_id)
            SELECT claimed.id, claimed.attempts, d.week_start, d.week_end, d.subject, d.body,
                   c.name, c.enabled AND c.send_digest AND c.kind = 2, c.email_recipients
            FROM claimed
            JOIN alerting.digest d ON d.week_end = claimed.week_end
            JOIN alerting.channel c ON c.id = claimed.channel_id
            ORDER BY claimed.id
            """);
        command.Parameters.AddWithValue(now);
        command.Parameters.AddWithValue(limit);
        command.Parameters.AddWithValue(leaseUntil);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var claimed = new List<DueDigest>();

        while (await reader.ReadAsync(cancellationToken))
        {
            var week = new DigestWeek(reader.GetFieldValue<DateTimeOffset>(2), reader.GetFieldValue<DateTimeOffset>(3));

            claimed.Add(new DueDigest(
                reader.GetInt64(0),
                reader.GetInt32(1),
                new WeeklyDigest(week, reader.GetString(4), reader.GetString(5)),
                reader.GetString(6),
                reader.GetBoolean(7),
                reader.IsDBNull(8) ? [] : reader.GetFieldValue<string[]>(8)));
        }

        return claimed;
    }

    /// <summary>Settles a delivery the email server accepted.</summary>
    /// <param name="id">The delivery's ID.</param>
    /// <param name="at">When it was accepted.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>A task that completes when the delivery is settled.</returns>
    public async Task MarkSentAsync(long id, DateTimeOffset at, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            UPDATE alerting.digest_delivery
            SET state = 1, sent_at = $2, last_attempt_at = $2, last_error = NULL
            WHERE id = $1
            """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(at);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>
    /// Records a failed try. With a next try time the delivery waits for it; without one it has failed for good.
    /// </summary>
    /// <param name="id">The delivery's ID.</param>
    /// <param name="error">Why it failed, in words for an administrator.</param>
    /// <param name="at">When the try ended.</param>
    /// <param name="nextAttemptAt">When to try again, or <see langword="null"/> to give up.</param>
    /// <param name="cancellationToken">Cancels the update.</param>
    /// <returns>A task that completes when the try is recorded.</returns>
    public async Task MarkFailedAsync(
        long id,
        string error,
        DateTimeOffset at,
        DateTimeOffset? nextAttemptAt,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            UPDATE alerting.digest_delivery
            SET state = CASE WHEN $4::timestamptz IS NULL THEN 2 ELSE 0 END,
                next_attempt_at = coalesce($4, next_attempt_at),
                last_attempt_at = $3,
                last_error = $2
            WHERE id = $1
            """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(error);
        command.Parameters.AddWithValue(at);
        command.Parameters.AddWithValue(NpgsqlDbType.TimestampTz, (object?)nextAttemptAt ?? DBNull.Value);

        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>Lists the deliveries of one week's digest, in the order they were queued.</summary>
    /// <param name="weekEnd">The end of the week.</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>The deliveries with their channel's name.</returns>
    public async Task<IReadOnlyList<DigestDelivery>> ListDeliveriesAsync(
        DateTimeOffset weekEnd,
        CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand(
            """
            SELECT d.id, d.week_end, d.channel_id, c.name, d.state, d.attempts, d.next_attempt_at, d.last_error,
                   d.sent_at
            FROM alerting.digest_delivery d
            JOIN alerting.channel c ON c.id = d.channel_id
            WHERE d.week_end = $1
            ORDER BY d.id
            """);
        command.Parameters.AddWithValue(weekEnd);

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var deliveries = new List<DigestDelivery>();

        while (await reader.ReadAsync(cancellationToken))
        {
            deliveries.Add(new DigestDelivery(
                reader.GetInt64(0),
                reader.GetFieldValue<DateTimeOffset>(1),
                reader.GetGuid(2),
                reader.GetString(3),
                (DeliveryState)reader.GetInt16(4),
                reader.GetInt32(5),
                reader.GetFieldValue<DateTimeOffset>(6),
                reader.IsDBNull(7) ? null : reader.GetString(7),
                reader.IsDBNull(8) ? null : reader.GetFieldValue<DateTimeOffset>(8)));
        }

        return deliveries;
    }

    /// <summary>Deletes the digests of weeks that ended before a time, with their deliveries.</summary>
    /// <param name="before">The cut-off time.</param>
    /// <param name="cancellationToken">Cancels the delete.</param>
    /// <returns>How many digests were deleted.</returns>
    public async Task<int> DeleteBeforeAsync(DateTimeOffset before, CancellationToken cancellationToken)
    {
        await using var command = dataSource.CreateCommand("DELETE FROM alerting.digest WHERE week_end < $1");
        command.Parameters.AddWithValue(before);

        return await command.ExecuteNonQueryAsync(cancellationToken);
    }
}
