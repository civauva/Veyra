using System.Globalization;
using System.Text;
using Npgsql;
using NpgsqlTypes;
using Veyra.Alerting.Alerts;
using Veyra.Core.Advice;
using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Things;
using Veyra.Core.Uptime;

namespace Veyra.Alerting.Advice;

/// <summary>
/// Reads the Advice list (VEY-208, ADR 0067) in one query over the three tables that hold its sources: the open
/// alerts at the Advice level, the N+1 findings that are not gone, and the stored findings that are not gone. Each
/// source is read only when the person may view its area, and only the blocks they see (ADR 0047), on the server.
/// </summary>
/// <remarks>
/// Every source reads only what is open or found now, through a partial index of its own, so the read is as large as
/// the list and not as the history. A statement that runs longer than <see cref="Budget"/> is stopped: the list
/// answers that it is busy rather than hold a connection.
/// </remarks>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
/// <param name="uptime">The uptime checks, which name a check by its ID; null without the Uptime module.</param>
internal sealed class AdviceReader(NpgsqlDataSource dataSource, IUptimeHealth? uptime = null) : IAdviceCounts
{
    /// <summary>The longest one statement of the read may run.</summary>
    public static readonly TimeSpan Budget = TimeSpan.FromSeconds(3);

    // The columns every source's arm gives, in this order, so the arms join with UNION ALL.
    private const string _columns =
        "source, id, rule, thing_kind, block_kind, environment, block_name, part, thing_part, job_source, title, why, "
        + "fix, script, severity, impact, since, came_back_at, link, value, statement, method, route";

    // A host's, database server's, or container's rows are one thing in every environment, as the lists name them.
    private const string _thingEnvironment =
        "CASE WHEN thing_kind IN ('host', 'database', 'container') THEN '' ELSE coalesce(environment, '') END";

    /// <summary>Reads one page of the list, the rows per thing, and how many rows there are.</summary>
    /// <param name="query">The filters, the order, and where the page starts.</param>
    /// <param name="access">The person's access: the areas of the sources, and what they see.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The page.</returns>
    /// <exception cref="TimeoutException">A statement of the read ran longer than <see cref="Budget"/>.</exception>
    public async Task<AdvicePage> ListAsync(AdviceQuery query, CallerAccess access, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);
        ArgumentNullException.ThrowIfNull(access);

        var sources = AdviceSources.Readable(query.Sources, access);

        if (sources.Count == 0)
        {
            return new AdvicePage([], [], 0, null);
        }

        var checks = await ChecksAsync(query.Thing?.Kind == ThingKinds.Check, cancellationToken);
        var target = query.Thing is { } thing ? AdviceThings.Resolve(thing, checks) : null;
        var unknown = query.Thing is not null && target is null;
        var scope = access.Scope;

        var page = Select(sources, scope, query, target, unknown, Paged(query));
        var total = Select(sources, scope, query, target, unknown, "SELECT count(*)::int");
        var things = Select(
            sources,
            scope,
            query with { Thing = null },
            null,
            false,
            $"SELECT thing_kind, {_thingEnvironment}, block_kind, block_name, thing_part, job_source, count(*)::int",
            " GROUP BY 1, 2, 3, 4, 5, 6");

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using var batch = new NpgsqlBatch(connection, transaction);
        batch.BatchCommands.Add(Limit());
        batch.BatchCommands.Add(page);
        batch.BatchCommands.Add(total);
        batch.BatchCommands.Add(things);

        var rows = new List<AdviceRow>();
        var counts = new List<AdviceThingCount>();
        var found = 0;

        try
        {
            await using var reader = await batch.ExecuteReaderAsync(cancellationToken);

            // The budget's own statement answers one row.
            await reader.NextResultAsync(cancellationToken);

            while (await reader.ReadAsync(cancellationToken))
            {
                rows.Add(ReadRow(reader));
            }

            await reader.NextResultAsync(cancellationToken);
            found = await reader.ReadAsync(cancellationToken) ? reader.GetInt32(0) : 0;
            await reader.NextResultAsync(cancellationToken);

            while (await reader.ReadAsync(cancellationToken))
            {
                counts.Add(new AdviceThingCount(
                    reader.GetString(0),
                    reader.GetString(1),
                    KindOf(reader.GetString(2)),
                    reader.GetString(3),
                    reader.IsDBNull(4) ? null : reader.GetString(4),
                    reader.IsDBNull(5) ? null : reader.GetString(5),
                    reader.GetInt32(6)));
            }
        }
        catch (PostgresException exception)
            when (exception.SqlState == PostgresErrorCodes.QueryCanceled && !cancellationToken.IsCancellationRequested)
        {
            throw new TimeoutException("The Advice list took longer than its budget and was stopped.", exception);
        }

        await transaction.CommitAsync(cancellationToken);

        if (rows.Count <= query.Limit)
        {
            return new AdvicePage(rows, counts, found, null);
        }

        var shown = rows.Take(query.Limit).ToList();
        var last = shown[^1];

        return new AdvicePage(
            shown,
            counts,
            found,
            new AdviceCursor(query.Sort, (int)last.Severity, last.Impact ?? -1, last.Since, last.Id));
    }

    /// <inheritdoc />
    public async Task<int> CountAsync(ThingId thing, CallerAccess access, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(thing);
        ArgumentNullException.ThrowIfNull(access);

        var sources = AdviceSources.Readable([], access);

        if (sources.Count == 0)
        {
            return 0;
        }

        var checks = await ChecksAsync(thing.Kind == ThingKinds.Check, cancellationToken);

        if (AdviceThings.Resolve(thing, checks) is not { } target)
        {
            return 0;
        }

        var count = Select(
            sources,
            access.Scope,
            new AdviceQuery([], null, null, thing, AdviceSort.Impact, null, 1),
            target,
            false,
            "SELECT count(*)::int");

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);
        await using var batch = new NpgsqlBatch(connection, transaction);
        batch.BatchCommands.Add(Limit());
        batch.BatchCommands.Add(count);

        try
        {
            await using var reader = await batch.ExecuteReaderAsync(cancellationToken);
            await reader.NextResultAsync(cancellationToken);

            return await reader.ReadAsync(cancellationToken) ? reader.GetInt32(0) : 0;
        }
        catch (PostgresException exception)
            when (exception.SqlState == PostgresErrorCodes.QueryCanceled && !cancellationToken.IsCancellationRequested)
        {
            throw new TimeoutException(
                "Counting a thing's advice took longer than its budget and was stopped.",
                exception);
        }
    }

    /// <summary>
    /// The checks, when a thing of the list may be one; reading them costs a query of the Uptime module.
    /// </summary>
    /// <param name="needed">Whether they are needed.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The checks; none without the Uptime module or when not needed.</returns>
    public async Task<IReadOnlyList<CheckHealth>> ChecksAsync(bool needed, CancellationToken cancellationToken) =>
        needed && uptime is not null ? await uptime.ListAsync(cancellationToken) : [];

    // Stops every statement of the read's transaction that runs longer than the budget.
    private static NpgsqlBatchCommand Limit()
    {
        var command = new NpgsqlBatchCommand("SELECT set_config('statement_timeout', $1, true)");
        command.Parameters.Add(new NpgsqlParameter
        {
            Value = ((long)Budget.TotalMilliseconds).ToString(CultureInfo.InvariantCulture),
        });

        return command;
    }

    // The page's rows in its order, from where the previous page ended, one more than the page to know whether another
    // follows.
    private static Func<Func<object, string>, (string Select, string Tail)> Paged(AdviceQuery query) => parameter =>
    {
        var after = "";

        if (query.After is { } cursor)
        {
            after = query.Sort == AdviceSort.Newest
                ? $" AND (since, id COLLATE \"C\") < ({parameter(cursor.Since)}, {parameter(cursor.Id)} COLLATE \"C\")"
                : $" AND (severity, coalesce(impact, -1), since, id COLLATE \"C\")"
                    + $" < ({parameter((short)cursor.Severity)}, {parameter(cursor.Impact)}, {parameter(cursor.Since)},"
                    + $" {parameter(cursor.Id)} COLLATE \"C\")";
        }

        var order = query.Sort == AdviceSort.Newest
            ? "since DESC, id COLLATE \"C\" DESC"
            : "severity DESC, coalesce(impact, -1) DESC, since DESC, id COLLATE \"C\" DESC";

        return ($"SELECT {_columns}", $"{after} ORDER BY {order} LIMIT {parameter(query.Limit + 1)}");
    };

    private static NpgsqlBatchCommand Select(
        IReadOnlyList<string> sources,
        ReadScope scope,
        AdviceQuery query,
        AdviceTarget? target,
        bool unknown,
        string select,
        string tail = "") =>
        Select(sources, scope, query, target, unknown, _ => (select, tail));

    // One statement over the sources: their arms joined, then the filters, then what the statement makes of the rows.
    private static NpgsqlBatchCommand Select(
        IReadOnlyList<string> sources,
        ReadScope scope,
        AdviceQuery query,
        AdviceTarget? target,
        bool unknown,
        Func<Func<object, string>, (string Select, string Tail)> shape)
    {
        var command = new NpgsqlBatchCommand();

        string Parameter(object value)
        {
            command.Parameters.Add(value switch
            {
                string[] texts => new NpgsqlParameter<string[]>
                {
                    TypedValue = texts,
                    NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Text,
                },
                _ => new NpgsqlParameter { Value = value },
            });

            return $"${command.Parameters.Count}";
        }

        var arms = new List<string>();

        if (sources.Contains(AdviceSources.Alert))
        {
            arms.Add(AlertArm(Parameter));
        }

        if (sources.Contains(AdviceSources.NPlusOne))
        {
            arms.Add(NPlusOneArm());
        }

        if (sources.Where(FindingSources.IsSource).ToArray() is { Length: > 0 } stored)
        {
            arms.Add(FindingArm(Parameter(stored)));
        }

        var (select, tail) = shape(Parameter);
        var sql = new StringBuilder(select)
            .Append(" FROM (")
            .AppendJoin(" UNION ALL ", arms)
            .Append(CultureInfo.InvariantCulture, $") AS advice ({_columns}) WHERE true");

        // What the person sees (ADR 0047): their environments, and within them their blocks, or the environments one of
        // their teams sees whole.
        if (scope.Visible is { } visible)
        {
            sql.Append(CultureInfo.InvariantCulture, $" AND environment = ANY({Parameter(visible.ToArray())})");
        }

        if (scope.Blocks is { } blocks)
        {
            sql.Append(
                CultureInfo.InvariantCulture,
                $" AND ((block_kind || ':' || coalesce(environment, '') || ':' || block_name)"
                + $" = ANY({Parameter(blocks.NamedKeys.ToArray())})"
                + $" OR environment = ANY({Parameter(blocks.EveryBlockOf.ToArray())}))");
        }

        if (query.Environment is { } environment)
        {
            sql.Append(CultureInfo.InvariantCulture, $" AND environment = {Parameter(environment)}");
        }

        if (query.Kind is { } kind)
        {
            sql.Append(CultureInfo.InvariantCulture, $" AND thing_kind = {Parameter(kind)}");
        }

        if (unknown)
        {
            sql.Append(" AND false");
        }
        else if (target is not null)
        {
            sql.Append(
                CultureInfo.InvariantCulture,
                $" AND thing_kind = {Parameter(target.ThingKind)}"
                + $" AND block_kind = {Parameter(AlertSubject.KindNameOf(target.BlockKind))}"
                + $" AND block_name = {Parameter(target.BlockName)}");

            // A row that names no environment belongs to its thing in every environment, as on the thing's strip.
            if (target.Environment is { } own)
            {
                sql.Append(
                    CultureInfo.InvariantCulture,
                    $" AND (environment IS NULL OR environment = {Parameter(own)})");
            }

            if (target.Part is { } part)
            {
                sql.Append(CultureInfo.InvariantCulture, $" AND thing_part = {Parameter(part)}");
            }

            if (target.JobSource is { } jobSource)
            {
                sql.Append(CultureInfo.InvariantCulture, $" AND job_source = {Parameter(jobSource)}");
            }
        }

        sql.Append(tail);
        command.CommandText = sql.ToString();

        return command;
    }

    // The open alerts at the Advice level (ADR 0061). A job rule's alert names its job in its part and is the job's.
    private static string AlertArm(Func<object, string> parameter)
    {
        var jobRules = parameter(AdviceThings.JobRules.ToArray());
        var isJob = $"(alert.part IS NOT NULL AND alert.rule = ANY({jobRules}))";

        return $"""
            SELECT 'Alert'::text, 'Alert:' || alert.id::text, alert.rule,
                   CASE WHEN {isJob} THEN 'job' ELSE alert.block_kind END,
                   alert.block_kind, alert.environment, alert.block_name, alert.part,
                   CASE WHEN {isJob} OR alert.block_kind = 'container' THEN alert.part END,
                   CASE WHEN {isJob} THEN
                       CASE WHEN alert.rule = {parameter(AlertRules.JobFailed)} THEN '{AdviceThings.TracedJob}'
                            ELSE '{AdviceThings.AgentJob}' END
                   END,
                   NULL::text, NULL::text, NULL::text, NULL::text,
                   alert.severity, NULL::double precision, alert.opened_at, NULL::timestamptz, NULL::text,
                   alert.value, NULL::text, NULL::text, NULL::text
            FROM alerting.alert alert
            WHERE alert.resolved_at IS NULL AND alert.severity = {(short)AlertSeverity.Advice}
            """;
    }

    // The N+1 findings that are not gone (ADR 0039): a service's route that runs one statement many times a request.
    private static string NPlusOneArm() =>
        """
        SELECT 'NPlusOne'::text,
               'NPlusOne:' || md5(finding.service || chr(31) || finding.environment || chr(31) || finding.method
                   || chr(31) || finding.route || chr(31) || finding.statement),
               NULL::text, 'service'::text, 'service'::text, NULLIF(finding.environment, ''), finding.service,
               CASE WHEN finding.method = '' THEN finding.route ELSE finding.method || ' ' || finding.route END,
               NULL::text, NULL::text,
               NULL::text, NULL::text, NULL::text, NULL::text,
               1::smallint, NULL::double precision, finding.first_seen, finding.came_back_at, NULL::text,
               finding.latest_calls::double precision, finding.statement, NULLIF(finding.method, ''), finding.route
        FROM alerting.n_plus_one_finding finding
        WHERE finding.gone_at IS NULL
        """;

    // The stored findings that are not gone (ADR 0067): a SQL Server's findings and tuning advice.
    private static string FindingArm(string sources) =>
        $"""
        SELECT finding.source,
               finding.source || ':' || md5(finding.environment || chr(31) || finding.block_kind || chr(31)
                   || finding.block_name || chr(31) || finding.key),
               NULL::text, finding.block_kind, finding.block_kind, NULLIF(finding.environment, ''), finding.block_name,
               finding.part,
               CASE WHEN finding.block_kind = 'container' THEN finding.part END, NULL::text,
               finding.title, finding.why, finding.fix, finding.script,
               (CASE WHEN finding.severity = 'warning' THEN 2 ELSE 1 END)::smallint, finding.impact, finding.first_seen,
               finding.came_back_at, finding.link,
               NULL::double precision, NULL::text, NULL::text, NULL::text
        FROM alerting.finding finding
        WHERE finding.gone_at IS NULL AND finding.source = ANY({sources})
        """;

    private static AdviceRow ReadRow(NpgsqlDataReader reader)
    {
        string? Text(int ordinal) => reader.IsDBNull(ordinal) ? null : reader.GetString(ordinal);

        return new AdviceRow(
            reader.GetString(0),
            reader.GetString(1),
            Text(2),
            reader.GetString(3),
            KindOf(reader.GetString(4)),
            Text(5),
            reader.GetString(6),
            Text(7),
            Text(8),
            Text(9),
            Text(10),
            Text(11),
            Text(12),
            Text(13),
            reader.GetInt16(14) >= (short)AlertSeverity.Warning ? AlertSeverity.Warning : AlertSeverity.Advice,
            reader.IsDBNull(15) ? null : reader.GetDouble(15),
            reader.GetFieldValue<DateTimeOffset>(16),
            reader.IsDBNull(17) ? null : reader.GetFieldValue<DateTimeOffset>(17),
            Text(18),
            reader.IsDBNull(19) ? null : reader.GetDouble(19),
            Text(20),
            Text(21),
            Text(22));
    }

    private static AlertBlockKind KindOf(string kind) =>
        AlertSubject.TryParseKind(kind, out var parsed) ? parsed : AlertBlockKind.Service;
}
