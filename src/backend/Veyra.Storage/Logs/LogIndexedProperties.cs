using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Npgsql;
using Veyra.Core.LogQueries;

namespace Veyra.Storage.Logs;

/// <summary>
/// The indexed properties (ADR 0063): chosen once an hour from the queries people run, within the budget, or pinned by
/// an Admin; and the background work that builds their indexes on each day of logs, newest day first, and drops the
/// indexes of a property no longer indexed.
/// </summary>
/// <remarks>
/// <para>
/// What is indexed, which days have which index, and what queries asked of each property are kept in memory and read
/// again after each step, so planning a query and wording its hints cost no round trip. A property counts as indexed
/// on a range only when every day of it has its index; until then its terms are checked terms there, as the planner
/// then bounds them.
/// </para>
/// <para>
/// <c>CREATE INDEX CONCURRENTLY</c> builds a day's index while records keep arriving and searches keep running. A build
/// that fails leaves an invalid index, which the next step drops so the one after can build it again. New days, which
/// are created two days ahead, are the newest, so they get their indexes long before they receive records.
/// </para>
/// </remarks>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
/// <param name="clock">When a property is chosen or pinned, and the days of the uses.</param>
/// <param name="options">The budget, <see cref="StorageOptions.IndexedLogProperties"/>, read at each choice.</param>
/// <param name="logger">Receives each automatic change with its reason.</param>
internal sealed partial class LogIndexedProperties(
    NpgsqlDataSource dataSource,
    TimeProvider clock,
    IOptionsMonitor<StorageOptions>? options = null,
    ILogger<LogIndexedProperties>? logger = null) : ILogIndexedProperties
{
    /// <summary>Who chose a property that no Admin pinned.</summary>
    public const string ChosenBy = "Veyra";

    private static readonly TimeSpan _choiceInterval = TimeSpan.FromHours(1);

    private static readonly IReadOnlyDictionary<string, LogPropertyKind> _none =
        new Dictionary<string, LogPropertyKind>(StringComparer.Ordinal);

    private readonly ILogger _logger = logger ?? NullLogger<LogIndexedProperties>.Instance;

    private volatile State _state = State.Empty;

    // When the choice last ran, in ticks; an Admin's change sets it to 0 so the choice runs within the minute and the
    // budget holds. Read and written whole, from requests and the background step alike.
    private long _chosenAt;

    /// <summary>The budget as set, kept between 0 and the most there may be.</summary>
    private int Budget => Math.Clamp(
        (options?.CurrentValue ?? new StorageOptions()).IndexedLogProperties,
        0,
        LogPropertyNames.Most);

    /// <inheritdoc />
    public IReadOnlyDictionary<string, LogPropertyKind> ReadyFor(DateTimeOffset since, DateTimeOffset until)
    {
        var state = _state;

        if (state.Properties.Count == 0)
        {
            return _none;
        }

        var days = Days(since, until).Where(state.Partitions.Contains).ToList();
        var ready = new Dictionary<string, LogPropertyKind>(StringComparer.Ordinal);

        foreach (var property in state.Properties)
        {
            if (days.All(state.Indexed[property.Name].Contains))
            {
                ready[property.Name] = property.Kind;
            }
        }

        return ready;
    }

    /// <inheritdoc />
    public IReadOnlyList<LogChosenProperty> Chosen => _state.Chosen;

    /// <inheritdoc />
    public LogPropertyStanding StandingOf(string name, DateTimeOffset since, DateTimeOffset until)
    {
        var state = _state;
        var daysUsed = state.Demand.TryGetValue(name, out var demand) ? demand.DaysUsed : 0;

        if (state.Forbidden.ContainsKey(name))
        {
            return new LogPropertyStanding(name, LogPropertyState.Forbidden, null, 0, 0, daysUsed);
        }

        if (state.Properties.FirstOrDefault(property => property.Name == name) is { } indexed)
        {
            var days = state.Indexed[name];
            var ready = Days(since, until).Where(state.Partitions.Contains).All(days.Contains);

            return new LogPropertyStanding(
                name,
                ready ? LogPropertyState.IndexedAsOtherKind : LogPropertyState.Building,
                indexed.Kind,
                days.Count(state.Partitions.Contains),
                state.Partitions.Count,
                daysUsed);
        }

        var standing = state.Budget <= 0 ? LogPropertyState.Off
            : demand is { Qualifies: true } ? LogPropertyState.NextInLine
            : LogPropertyState.NotYet;

        return new LogPropertyStanding(name, standing, null, 0, state.Partitions.Count, daysUsed);
    }

    /// <inheritdoc />
    public async Task<LogPropertyReadout> ReadAsync(CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var catalog = await LoadAsync(connection, cancellationToken);
        var state = catalog.State;

        var indexed = state.Properties
            .Select(property =>
            {
                state.Demand.TryGetValue(property.Name, out var demand);
                var hash = LogPropertyIndexes.Hash(property.Name, property.Kind);

                return new LogIndexedProperty(
                    property.Name,
                    property.Kind,
                    property.Pinned,
                    property.Reason,
                    property.AddedAt,
                    property.AddedBy,
                    state.Indexed[property.Name].Count(state.Partitions.Contains),
                    state.Partitions.Count,
                    catalog.Indexes.Where(index => index.Valid && index.Hash == hash).Sum(index => index.Bytes),
                    demand?.DaysUsed ?? 0,
                    demand?.Queries ?? 0);
            })
            .OrderByDescending(property => property.Pinned)
            .ThenByDescending(property => property.DaysUsed)
            .ThenByDescending(property => property.Queries)
            .ThenBy(property => property.Name, StringComparer.Ordinal)
            .ToList();

        var candidates = state.Demand.Values
            .Where(demand => !state.Indexed.ContainsKey(demand.Name) && !state.Forbidden.ContainsKey(demand.Name))
            .OrderByDescending(demand => demand.Qualifies)
            .ThenByDescending(demand => demand.DaysUsed)
            .ThenByDescending(demand => demand.Queries)
            .ThenBy(demand => demand.Name, StringComparer.Ordinal)
            .Take(LogPropertyNames.Most)
            .Select(demand => new LogPropertyCandidate(
                demand.Name,
                demand.Kind,
                demand.DaysUsed,
                demand.Queries,
                demand.MostRefusals,
                demand.CheckedRecords,
                demand.Qualifies))
            .ToList();

        return new LogPropertyReadout(
            indexed,
            candidates,
            state.Forbidden.Values.OrderBy(forbidden => forbidden.Name, StringComparer.Ordinal).ToList(),
            state.Budget,
            LogPropertyNames.Most);
    }

    /// <inheritdoc />
    public async Task<LogPropertyChange> PinAsync(
        string name,
        LogPropertyKind kind,
        string by,
        CancellationToken cancellationToken)
    {
        if (!LogPropertyNames.IsValid(name))
        {
            throw new ArgumentException($"'{name}' is not a name a property can be indexed by.", nameof(name));
        }

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        // Two Admins pinning at once must not end with eleven pinned properties.
        await ExecuteAsync(
            connection,
            transaction,
            "LOCK TABLE storage.log_indexed_property IN SHARE ROW EXCLUSIVE MODE",
            cancellationToken);

        await using (var command = new NpgsqlCommand(
            """
            SELECT (SELECT pinned FROM storage.log_indexed_property WHERE name = $1),
                   (SELECT count(*) FROM storage.log_indexed_property WHERE pinned)
            """,
            connection,
            transaction))
        {
            command.Parameters.AddWithValue(name);
            await using var reader = await command.ExecuteReaderAsync(cancellationToken);
            await reader.ReadAsync(cancellationToken);

            if (!reader.IsDBNull(0) && reader.GetBoolean(0))
            {
                return LogPropertyChange.Exists;
            }

            if (reader.GetInt64(1) >= LogPropertyNames.Most)
            {
                return LogPropertyChange.Full;
            }
        }

        // A property chosen automatically becomes pinned as it is; another kind gives it new indexes.
        await using (var upsert = new NpgsqlCommand(
            """
            INSERT INTO storage.log_indexed_property (name, kind, added_at, added_by, pinned, reason, replaces)
            VALUES ($1, $2, $3, $4, true, NULL, NULL)
            ON CONFLICT (name) DO UPDATE SET
                kind = excluded.kind, added_at = excluded.added_at, added_by = excluded.added_by, pinned = true,
                reason = NULL, replaces = NULL
            """,
            connection,
            transaction))
        {
            upsert.Parameters.AddWithValue(name);
            upsert.Parameters.AddWithValue(Text(kind));
            upsert.Parameters.AddWithValue(clock.GetUtcNow());
            upsert.Parameters.AddWithValue(by);
            await upsert.ExecuteNonQueryAsync(cancellationToken);
        }

        await using (var allow = new NpgsqlCommand(
            "DELETE FROM storage.log_property_forbidden WHERE name = $1",
            connection,
            transaction))
        {
            allow.Parameters.AddWithValue(name);
            await allow.ExecuteNonQueryAsync(cancellationToken);
        }

        await transaction.CommitAsync(cancellationToken);
        await ChangedAsync(connection, cancellationToken);

        return LogPropertyChange.Added;
    }

    /// <inheritdoc />
    public async Task<bool> UnpinAsync(string name, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var removed = await ChangeAsync(
            connection,
            "DELETE FROM storage.log_indexed_property WHERE name = $1 AND pinned",
            cancellationToken,
            name);

        await ChangedAsync(connection, cancellationToken);

        return removed;
    }

    /// <inheritdoc />
    public async Task<bool> ForbidAsync(string name, string by, CancellationToken cancellationToken)
    {
        if (!LogPropertyNames.IsValid(name))
        {
            throw new ArgumentException($"'{name}' is not a name a property can be indexed by.", nameof(name));
        }

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var forbidden = await ChangeAsync(
            connection,
            """
            WITH stopped AS (DELETE FROM storage.log_indexed_property WHERE name = $1)
            INSERT INTO storage.log_property_forbidden (name, forbidden_at, forbidden_by) VALUES ($1, $2, $3)
            ON CONFLICT (name) DO NOTHING
            """,
            cancellationToken,
            name,
            clock.GetUtcNow(),
            by);

        await ChangedAsync(connection, cancellationToken);

        return forbidden;
    }

    /// <inheritdoc />
    public async Task<bool> AllowAsync(string name, CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var allowed = await ChangeAsync(
            connection,
            "DELETE FROM storage.log_property_forbidden WHERE name = $1",
            cancellationToken,
            name);

        await ChangedAsync(connection, cancellationToken);

        return allowed;
    }

    /// <summary>Whether the choice should run: an hour after the last, or at once after an Admin's change.</summary>
    /// <returns><see langword="true"/> when <see cref="ChooseAsync"/> is due.</returns>
    public bool ChoiceDue() => clock.GetUtcNow().UtcTicks - Interlocked.Read(ref _chosenAt) >= _choiceInterval.Ticks;

    /// <summary>
    /// Chooses the indexed properties from the uses of the last 30 days (ADR 0063, section 2), applies the changes, and
    /// deletes older uses. The indexes follow in the background, through <see cref="BuildNextAsync"/>.
    /// </summary>
    /// <param name="cancellationToken">Cancels the run; nothing is changed then.</param>
    /// <returns>A task that completes when the choice is applied.</returns>
    public async Task ChooseAsync(CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();
        var today = DateOnly.FromDateTime(now.UtcDateTime);

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await ChangeAsync(
            connection,
            "DELETE FROM storage.log_property_use WHERE day < $1",
            cancellationToken,
            today.AddDays(1 - LogPropertyChooser.UnusedDays));

        var state = (await LoadAsync(connection, cancellationToken)).State;
        var chosen = state.Properties
            .Select(property => new LogPropertyChosen(property.Name, property.Kind, property.Pinned, property.AddedAt))
            .ToList();
        var lastReplacement = state.Properties
            .Where(property => property.Replaces is not null)
            .Max(property => (DateTimeOffset?)property.AddedAt);
        var choices = LogPropertyChooser.Choose(
            chosen,
            state.Demand.Values.ToList(),
            state.Forbidden.Keys.ToHashSet(StringComparer.Ordinal),
            state.Budget,
            now,
            lastReplacement);

        if (choices.Added.Count > 0 || choices.Dropped.Count > 0)
        {
            await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

            foreach (var drop in choices.Dropped)
            {
                await using var delete = new NpgsqlCommand(
                    "DELETE FROM storage.log_indexed_property WHERE name = $1 AND NOT pinned",
                    connection,
                    transaction);
                delete.Parameters.AddWithValue(drop.Name);
                await delete.ExecuteNonQueryAsync(cancellationToken);
            }

            foreach (var add in choices.Added)
            {
                await using var insert = new NpgsqlCommand(
                    """
                    INSERT INTO storage.log_indexed_property (name, kind, added_at, added_by, pinned, reason, replaces)
                    VALUES ($1, $2, $3, $4, false, $5, $6)
                    ON CONFLICT (name) DO NOTHING
                    """,
                    connection,
                    transaction);
                insert.Parameters.AddWithValue(add.Name);
                insert.Parameters.AddWithValue(Text(add.Kind));
                insert.Parameters.AddWithValue(now);
                insert.Parameters.AddWithValue(ChosenBy);
                insert.Parameters.AddWithValue(add.Reason);
                insert.Parameters.AddWithValue((object?)add.Replaces ?? DBNull.Value);
                await insert.ExecuteNonQueryAsync(cancellationToken);
            }

            await transaction.CommitAsync(cancellationToken);

            foreach (var drop in choices.Dropped)
            {
                LogDropped(drop.Name, drop.Reason);
            }

            foreach (var add in choices.Added)
            {
                LogAdded(add.Name, add.Kind, add.Reason);
            }

            await LoadAsync(connection, cancellationToken);
        }

        Interlocked.Exchange(ref _chosenAt, now.UtcTicks);
    }

    /// <summary>
    /// Takes one step: drops one index no property needs, or one that a failed build left invalid, or else builds the
    /// missing index of the newest day.
    /// </summary>
    /// <param name="cancellationToken">
    /// Cancels the step; a build cancelled is left invalid and dropped next time.
    /// </param>
    /// <returns>
    /// Whether there was a step to take; <see langword="false"/> when every index is as it should be.
    /// </returns>
    public async Task<bool> BuildNextAsync(CancellationToken cancellationToken)
    {
        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        var catalog = await LoadAsync(connection, cancellationToken);

        var wanted = catalog.State.Properties
            .Select(property => LogPropertyIndexes.Hash(property.Name, property.Kind))
            .ToHashSet(StringComparer.Ordinal);

        if (catalog.Indexes.FirstOrDefault(index => !index.Valid || !wanted.Contains(index.Hash)) is { } extra)
        {
            // The name came from the catalog and matched the pattern of these indexes, so it is safe to write.
            await BuildAsync(
                connection,
                $"DROP INDEX CONCURRENTLY IF EXISTS storage.{extra.Name}",
                cancellationToken);
        }
        else if (Missing(catalog.State).FirstOrDefault() is ({ } property, var day))
        {
            await BuildAsync(
                connection,
                LogPropertyIndexes.Create(day, property.Name, property.Kind),
                cancellationToken);
        }
        else
        {
            return false;
        }

        await LoadAsync(connection, cancellationToken);

        return true;
    }

    /// <summary>How a kind is written in the tables.</summary>
    /// <param name="kind">The kind.</param>
    /// <returns><c>text</c> or <c>number</c>.</returns>
    public static string Text(LogPropertyKind kind) => kind == LogPropertyKind.Number ? "number" : "text";

    private static LogPropertyKind Kind(string text) =>
        text == "number" ? LogPropertyKind.Number : LogPropertyKind.Text;

    // The indexes not yet built, newest day first.
    private static IEnumerable<(Property Property, DateOnly Day)> Missing(State state) =>
        state.Partitions
            .OrderByDescending(day => day)
            .SelectMany(day => state.Properties
                .Where(property => !state.Indexed[property.Name].Contains(day))
                .Select(property => (property, day)));

    private static IEnumerable<DateOnly> Days(DateTimeOffset from, DateTimeOffset to)
    {
        var first = DateOnly.FromDateTime(from.UtcDateTime);
        var last = DateOnly.FromDateTime((to > from ? to.AddTicks(-1) : from).UtcDateTime);

        for (var day = first; day <= last; day = day.AddDays(1))
        {
            yield return day;
        }
    }

    // After an Admin's change: the planner sees it at once, and the choice runs within the minute to hold the budget.
    private async Task ChangedAsync(NpgsqlConnection connection, CancellationToken cancellationToken)
    {
        await LoadAsync(connection, cancellationToken);
        Interlocked.Exchange(ref _chosenAt, 0);
    }

    /// <summary>Reads everything the choice and the planner need, and keeps it in memory.</summary>
    private async Task<Catalog> LoadAsync(NpgsqlConnection connection, CancellationToken token)
    {
        var properties = new List<Property>();

        await using (var command = new NpgsqlCommand(
            """
            SELECT name, kind, added_at, added_by, pinned, reason, replaces
            FROM storage.log_indexed_property
            ORDER BY added_at, name
            """,
            connection))
        await using (var reader = await command.ExecuteReaderAsync(token))
        {
            while (await reader.ReadAsync(token))
            {
                properties.Add(new Property(
                    reader.GetString(0),
                    Kind(reader.GetString(1)),
                    reader.GetFieldValue<DateTimeOffset>(2),
                    reader.GetString(3),
                    reader.GetBoolean(4),
                    reader.IsDBNull(5) ? null : reader.GetString(5),
                    reader.IsDBNull(6) ? null : reader.GetString(6)));
            }
        }

        var forbidden = new Dictionary<string, LogPropertyForbidden>(StringComparer.Ordinal);

        await using (var command = new NpgsqlCommand(
            "SELECT name, forbidden_at, forbidden_by FROM storage.log_property_forbidden",
            connection))
        await using (var reader = await command.ExecuteReaderAsync(token))
        {
            while (await reader.ReadAsync(token))
            {
                forbidden[reader.GetString(0)] = new LogPropertyForbidden(
                    reader.GetString(0),
                    reader.GetFieldValue<DateTimeOffset>(1),
                    reader.GetString(2));
            }
        }

        var today = DateOnly.FromDateTime(clock.GetUtcNow().UtcDateTime);
        var uses = new List<LogPropertyUseRow>();

        await using (var command = new NpgsqlCommand(
            """
            SELECT day, name, kind, queries, refusals, checked_records
            FROM storage.log_property_use
            WHERE day >= $1 AND day <= $2
            """,
            connection))
        {
            command.Parameters.AddWithValue(today.AddDays(1 - LogPropertyChooser.UnusedDays));
            command.Parameters.AddWithValue(today);
            await using var reader = await command.ExecuteReaderAsync(token);

            while (await reader.ReadAsync(token))
            {
                uses.Add(new LogPropertyUseRow(
                    reader.GetFieldValue<DateOnly>(0),
                    reader.GetString(1),
                    Kind(reader.GetString(2)),
                    reader.GetInt32(3),
                    reader.GetInt32(4),
                    reader.GetInt64(5)));
            }
        }

        var partitions = new HashSet<DateOnly>();
        var indexes = new List<Index>();

        // The partitions of the records, and the indexes of properties on each, with whether a build finished.
        await using (var command = new NpgsqlCommand(
            """
            SELECT p.relname, i.relname, coalesce(x.indisvalid, false), coalesce(pg_relation_size(i.oid), 0)
            FROM pg_inherits h
            JOIN pg_class p ON p.oid = h.inhrelid
            LEFT JOIN (pg_index x JOIN pg_class i ON i.oid = x.indexrelid AND i.relname LIKE 'log\_record\_%\_prop\_%')
                ON x.indrelid = h.inhrelid
            WHERE h.inhparent = 'storage.log_record'::regclass
            """,
            connection))
        await using (var reader = await command.ExecuteReaderAsync(token))
        {
            while (await reader.ReadAsync(token))
            {
                if (LogPropertyIndexes.TryReadDay(reader.GetString(0), out var day))
                {
                    partitions.Add(day);
                }

                if (!reader.IsDBNull(1)
                    && LogPropertyIndexes.TryRead(reader.GetString(1), out var indexDay, out var hash))
                {
                    indexes.Add(
                        new Index(reader.GetString(1), indexDay, hash, reader.GetBoolean(2), reader.GetInt64(3)));
                }
            }
        }

        var indexed = properties.ToDictionary(
            property => property.Name,
            property =>
            {
                var hash = LogPropertyIndexes.Hash(property.Name, property.Kind);

                return (IReadOnlySet<DateOnly>)indexes
                    .Where(index => index.Valid && index.Hash == hash)
                    .Select(index => index.Day)
                    .ToHashSet();
            },
            StringComparer.Ordinal);

        var state = new State(
            properties,
            partitions,
            indexed,
            LogPropertyChooser.Demand(uses, today).ToDictionary(demand => demand.Name, StringComparer.Ordinal),
            forbidden,
            Budget);
        _state = state;

        return new Catalog(state, indexes);
    }

    private static async Task<bool> ChangeAsync(
        NpgsqlConnection connection,
        string sql,
        CancellationToken token,
        params object[] parameters)
    {
        await using var command = new NpgsqlCommand(sql, connection);

        foreach (var parameter in parameters)
        {
            command.Parameters.AddWithValue(parameter);
        }

        return await command.ExecuteNonQueryAsync(token) > 0;
    }

    private static async Task ExecuteAsync(
        NpgsqlConnection connection,
        NpgsqlTransaction transaction,
        string sql,
        CancellationToken token)
    {
        await using var command = new NpgsqlCommand(sql, connection, transaction);
        await command.ExecuteNonQueryAsync(token);
    }

    private static async Task BuildAsync(NpgsqlConnection connection, string sql, CancellationToken token)
    {
        // A busy day takes a minute or more to index, far beyond the default 30 seconds; a timeout would leave every
        // retry invalid the same way. Stopping Veyra still cancels it.
        await using var command = new NpgsqlCommand(sql, connection) { CommandTimeout = 0 };
        await command.ExecuteNonQueryAsync(token);
    }

    [LoggerMessage(
        Level = LogLevel.Information,
        Message = "Indexing the log property {Property} as {Kind}: {Reason}")]
    private partial void LogAdded(string property, LogPropertyKind kind, string reason);

    [LoggerMessage(Level = LogLevel.Information, Message = "Stopped indexing the log property {Property}: {Reason}")]
    private partial void LogDropped(string property, string reason);

    private sealed record Property(
        string Name,
        LogPropertyKind Kind,
        DateTimeOffset AddedAt,
        string AddedBy,
        bool Pinned,
        string? Reason,
        string? Replaces);

    private sealed record Index(string Name, DateOnly Day, string Hash, bool Valid, long Bytes);

    private sealed record Catalog(State State, IReadOnlyList<Index> Indexes);

    private sealed record State(
        IReadOnlyList<Property> Properties,
        IReadOnlySet<DateOnly> Partitions,
        IReadOnlyDictionary<string, IReadOnlySet<DateOnly>> Indexed,
        IReadOnlyDictionary<string, LogPropertyDemand> Demand,
        IReadOnlyDictionary<string, LogPropertyForbidden> Forbidden,
        int Budget)
    {
        // Built once per state, so the log writer reads it for every batch without allocating.
        public IReadOnlyList<LogChosenProperty> Chosen { get; } =
            [.. Properties.Select(property => new LogChosenProperty(property.Name, property.Kind, property.AddedAt))];

        public static State Empty { get; } = new(
            [],
            new HashSet<DateOnly>(),
            new Dictionary<string, IReadOnlySet<DateOnly>>(StringComparer.Ordinal),
            new Dictionary<string, LogPropertyDemand>(StringComparer.Ordinal),
            new Dictionary<string, LogPropertyForbidden>(StringComparer.Ordinal),
            0);
    }
}
