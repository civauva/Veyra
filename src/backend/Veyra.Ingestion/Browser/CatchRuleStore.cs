using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using Npgsql;
using Veyra.Core.Traces.Catching;

namespace Veyra.Ingestion.Browser;

/// <summary>
/// Keeps the catch rules in <c>ingestion.catch_rule</c> (ADR 0086), the active ones of each app cached for browsers'
/// configuration reads, and adds up what they caught.
/// </summary>
/// <param name="dataSource">The database; without one there are no rules and none can be made.</param>
/// <param name="clock">The clock for the rules' times.</param>
internal sealed class CatchRuleStore(NpgsqlDataSource? dataSource, TimeProvider clock) : ICatchRules
{
    /// <summary>How many rules an app may have active at once.</summary>
    public const int MaxActive = CatchRule.MaxActive;

    /// <summary>How long an app's active rules are served from memory before they are read again.</summary>
    public static readonly TimeSpan CacheDuration = TimeSpan.FromSeconds(15);

    /// <summary>How long an ended rule stays listed, with what it caught.</summary>
    public static readonly TimeSpan KeptListed = TimeSpan.FromDays(1);

    private const string _columns =
        "id, service, environment, action, route, only_mine, code_hash, slower_than_ms, failed_only, max_traces, "
        + "ends_at, caught, created_by, created_by_name, created_at, stopped_at";

    private readonly ConcurrentDictionary<(string Service, string Environment), Cached> _active = new();

    /// <inheritdoc />
    public async Task<IReadOnlyList<CatchRule>> ListAsync(
        string service,
        string environment,
        CancellationToken cancellationToken)
    {
        if (dataSource is null)
        {
            return [];
        }

        await using var command = dataSource.CreateCommand(
            $"""
            SELECT {_columns} FROM ingestion.catch_rule
            WHERE service = $1 AND environment = $2 AND ends_at > $3
            ORDER BY created_at DESC, id
            """);
        command.Parameters.AddWithValue(service);
        command.Parameters.AddWithValue(environment);
        command.Parameters.AddWithValue(clock.GetUtcNow() - KeptListed);

        var rules = await ReadAllAsync(command, cancellationToken);
        var since = clock.GetUtcNow() - KeptListed;

        // A rule stopped early or full ends then, not at its end time.
        return [.. rules.Where(rule => (rule.StoppedAt ?? rule.EndsAt) > since)];
    }

    /// <summary>
    /// The app's active rules, as browsers are served them; read again at most every 15 seconds.
    /// </summary>
    /// <param name="service">The app's service.</param>
    /// <param name="environment">The app's environment.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The rules that still catch.</returns>
    public async Task<IReadOnlyList<CatchRule>> ActiveAsync(
        string service,
        string environment,
        CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();

        if (_active.TryGetValue((service, environment), out var cached) && now < cached.RecheckAt)
        {
            return [.. cached.Rules.Where(rule => rule.IsActive(now))];
        }

        var listed = await ListAsync(service, environment, cancellationToken);
        var active = listed.Where(rule => rule.IsActive(now)).ToList();
        _active[(service, environment)] = new Cached(active, now + CacheDuration);

        return active;
    }

    /// <inheritdoc />
    public async Task<CreatedCatchRule?> CreateAsync(NewCatchRule rule, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(rule);

        if (dataSource is null)
        {
            throw new InvalidOperationException("Catch rules need the database, which is not configured.");
        }

        var now = clock.GetUtcNow();
        var code = rule.OnlyMine ? NewCode() : null;
        var made = new CatchRule(
            Guid.CreateVersion7(),
            rule.Service,
            rule.Environment,
            rule.Action,
            rule.Route,
            rule.OnlyMine,
            code is null ? null : HashOf(code),
            rule.SlowerThanMs,
            rule.FailedOnly,
            rule.MaxTraces,
            rule.EndsAt,
            0,
            rule.CreatedBy,
            rule.CreatedByName,
            now,
            null);

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        // One app's rules are made one at a time, so two people cannot both make its eleventh.
        await using (var guard = new NpgsqlCommand(
            "SELECT pg_advisory_xact_lock(hashtext($1 || '/' || $2))",
            connection,
            transaction))
        {
            guard.Parameters.AddWithValue(rule.Service);
            guard.Parameters.AddWithValue(rule.Environment);
            await guard.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var count = new NpgsqlCommand(
            """
            SELECT count(*)::int FROM ingestion.catch_rule
            WHERE service = $1 AND environment = $2 AND ends_at > $3 AND stopped_at IS NULL
              AND (max_traces IS NULL OR caught < max_traces)
            """,
            connection,
            transaction))
        {
            count.Parameters.AddWithValue(rule.Service);
            count.Parameters.AddWithValue(rule.Environment);
            count.Parameters.AddWithValue(now);

            if ((int)(await count.ExecuteScalarAsync(cancellationToken))! >= MaxActive)
            {
                return null;
            }
        }

        await using (var insert = new NpgsqlCommand(
            """
            INSERT INTO ingestion.catch_rule
                (id, service, environment, action, route, only_mine, code_hash, slower_than_ms, failed_only,
                 max_traces, ends_at, caught, created_by, created_by_name, created_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 0, $12, $13, $14)
            """,
            connection,
            transaction))
        {
            insert.Parameters.AddWithValue(made.Id);
            insert.Parameters.AddWithValue(made.Service);
            insert.Parameters.AddWithValue(made.Environment);
            insert.Parameters.AddWithValue((object?)made.Action ?? DBNull.Value);
            insert.Parameters.AddWithValue((object?)made.Route ?? DBNull.Value);
            insert.Parameters.AddWithValue(made.OnlyMine);
            insert.Parameters.AddWithValue((object?)made.CodeHash ?? DBNull.Value);
            insert.Parameters.AddWithValue((object?)made.SlowerThanMs ?? DBNull.Value);
            insert.Parameters.AddWithValue(made.FailedOnly);
            insert.Parameters.AddWithValue((object?)made.MaxTraces ?? DBNull.Value);
            insert.Parameters.AddWithValue(made.EndsAt);
            insert.Parameters.AddWithValue(made.CreatedBy);
            insert.Parameters.AddWithValue(made.CreatedByName);
            insert.Parameters.AddWithValue(made.CreatedAt);
            await insert.ExecuteNonQueryAsync(cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);
        _active.TryRemove((made.Service, made.Environment), out _);

        return new CreatedCatchRule(made, code);
    }

    /// <inheritdoc />
    public async Task<CatchRule?> StopAsync(Guid id, CancellationToken cancellationToken)
    {
        if (dataSource is null)
        {
            return null;
        }

        await using var command = dataSource.CreateCommand(
            $"""
            UPDATE ingestion.catch_rule SET stopped_at = coalesce(stopped_at, $2)
            WHERE id = $1
            RETURNING {_columns}
            """);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(clock.GetUtcNow());

        var stopped = await ReadAllAsync(command, cancellationToken);

        if (stopped.Count == 0)
        {
            return null;
        }

        _active.TryRemove((stopped[0].Service, stopped[0].Environment), out _);

        return stopped[0];
    }

    /// <summary>Adds what the rules caught since the last write; a rule that reached its count stops catching.</summary>
    /// <param name="caught">Traces caught per rule.</param>
    /// <param name="cancellationToken">Cancels the write.</param>
    /// <returns>A task that completes when the counts are written.</returns>
    public async Task AddCaughtAsync(IReadOnlyDictionary<Guid, int> caught, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(caught);

        if (dataSource is null || caught.Count == 0)
        {
            return;
        }

        await using var command = dataSource.CreateCommand(
            """
            UPDATE ingestion.catch_rule AS rule SET caught = rule.caught + added.count
            FROM unnest($1::uuid[], $2::int[]) AS added(id, count)
            WHERE rule.id = added.id
            """);
        command.Parameters.AddWithValue(caught.Keys.ToArray());
        command.Parameters.AddWithValue(caught.Values.ToArray());
        await command.ExecuteNonQueryAsync(cancellationToken);
    }

    /// <summary>The hash a rule of one browser keeps of its catch code, and browsers compare.</summary>
    /// <param name="code">The catch code.</param>
    /// <returns>Its SHA-256 hash in lower-case hex.</returns>
    public static string HashOf(string code) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(code)));

    // 18 random bytes, URL-safe, so the code fits in a link as it is.
    private static string NewCode() =>
        Convert.ToBase64String(RandomNumberGenerator.GetBytes(18)).Replace('+', '-').Replace('/', '_');

    private static async Task<List<CatchRule>> ReadAllAsync(NpgsqlCommand command, CancellationToken cancellationToken)
    {
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var rules = new List<CatchRule>();

        while (await reader.ReadAsync(cancellationToken))
        {
            rules.Add(new CatchRule(
                reader.GetGuid(0),
                reader.GetString(1),
                reader.GetString(2),
                reader.IsDBNull(3) ? null : reader.GetString(3),
                reader.IsDBNull(4) ? null : reader.GetString(4),
                reader.GetBoolean(5),
                reader.IsDBNull(6) ? null : reader.GetString(6),
                reader.IsDBNull(7) ? null : reader.GetInt32(7),
                reader.GetBoolean(8),
                reader.IsDBNull(9) ? null : reader.GetInt32(9),
                reader.GetFieldValue<DateTimeOffset>(10),
                reader.GetInt32(11),
                reader.GetGuid(12),
                reader.GetString(13),
                reader.GetFieldValue<DateTimeOffset>(14),
                reader.IsDBNull(15) ? null : reader.GetFieldValue<DateTimeOffset>(15)));
        }

        return rules;
    }

    private sealed record Cached(IReadOnlyList<CatchRule> Rules, DateTimeOffset RecheckAt);
}
