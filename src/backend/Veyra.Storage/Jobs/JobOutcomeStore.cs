using Npgsql;
using NpgsqlTypes;
using Veyra.Core.Alerts;
using Veyra.Core.Jobs;
using Veyra.Core.Telemetry;

namespace Veyra.Storage.Jobs;

/// <summary>Reads how the jobs that may need a failed-job alert ended, from <c>storage.job_run</c> (ADR 0059).</summary>
/// <remarks>
/// The rule runs every 30 seconds, so the read grows with the jobs that failed and the open alerts, not with every run
/// of the day: the partial index of failed runs finds the jobs, and each job's runs are read through its key. The plan
/// test proves it.
/// </remarks>
/// <param name="dataSource">The PostgreSQL connection pool.</param>
internal sealed class JobOutcomeStore(NpgsqlDataSource dataSource) : IJobOutcomes
{
    // A job's runs, by its key, column by column so the key index finds them, from the FROM of a SELECT of the given
    // columns. A job without an environment is matched by IS NULL in a second branch, which the index can read where
    // IS NOT DISTINCT FROM could not.
    private static string RunsOfTheJob(string columns, string condition) =>
        $"""
        FROM storage.job_run AS run
        WHERE run.source = $3 AND run.environment = job.environment AND run.block_name = job.block_name
          AND run.job_name = job.job_name AND {condition}
        UNION ALL
        SELECT {columns}
        FROM storage.job_run AS run
        WHERE run.source = $3 AND run.environment IS NULL AND job.environment IS NULL
          AND run.block_name = job.block_name AND run.job_name = job.job_name AND {condition}
        """;

    /// <inheritdoc />
    public async Task<IReadOnlyList<JobOutcome>> ListAsync(
        JobOutcomeQuery query,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(query);

        await using var connection = await dataSource.OpenConnectionAsync(cancellationToken);
        await using var command = CreateOutcomesCommand(query);
        command.Connection = connection;

        await using var reader = await command.ExecuteReaderAsync(cancellationToken);
        var outcomes = new List<JobOutcome>();

        while (await reader.ReadAsync(cancellationToken))
        {
            // The writers store only kinds they know; an unknown one would read as a service.
            var kind = AlertSubject.TryParseKind(reader.GetString(1), out var known) ? known : AlertBlockKind.Service;
            var job = new JobKey(
                query.Source,
                reader.IsDBNull(0) ? null : reader.GetString(0),
                new TelemetryBlock(kind, reader.GetString(2)),
                reader.GetString(3));

            outcomes.Add(new JobOutcome(
                job,
                [.. reader.GetFieldValue<short[]>(4).Select(status => (JobRunStatus)status)],
                reader.GetBoolean(5)));
        }

        return outcomes;
    }

    /// <summary>
    /// Builds the statement that reads the jobs that failed in the window and the open alerts' jobs, each with its
    /// newest finished runs by when they ended, and whether it ran at all since a time. The plan test explains it.
    /// </summary>
    /// <param name="query">The window, the source, the open alerts' jobs, and how many runs each.</param>
    /// <returns>The command, without a connection, which the caller disposes.</returns>
    public static NpgsqlCommand CreateOutcomesCommand(JobOutcomeQuery query)
    {
        ArgumentNullException.ThrowIfNull(query);

        // Statuses: 0 succeeded, 1 failed, 2 running. A run ends at its start plus its duration; replicas of one service
        // write one job, so overlapping runs are told apart by when they ended.
        var finished = RunsOfTheJob(
            "run.status, run.run_id, run.started_at + run.duration_seconds * interval '1 second'",
            "run.started_at >= $1 AND run.started_at < $2 AND run.status <> 2");
        var ran = RunsOfTheJob("1", "run.started_at >= $9 AND run.started_at < $2");

        var command = new NpgsqlCommand(
            $$"""
            WITH open_job (environment, block_kind, block_name, job_name) AS (
                SELECT * FROM unnest($4::text[], $5::text[], $6::text[], $7::text[])
            ),
            job AS (
                SELECT DISTINCT environment, block_kind, block_name, job_name
                FROM storage.job_run
                WHERE status = 1 AND source = $3 AND started_at >= $1 AND started_at < $2
                UNION
                SELECT environment, block_kind, block_name, job_name FROM open_job
            )
            SELECT job.environment, job.block_kind, job.block_name, job.job_name,
                   coalesce(latest.statuses, '{}'::smallint[]),
                   EXISTS (SELECT 1 FROM (SELECT 1 {{ran}}) AS any_run)
            FROM job
            LEFT JOIN LATERAL (
                SELECT array_agg(newest.status ORDER BY newest.ended DESC NULLS LAST, newest.run_id DESC) AS statuses
                FROM (
                    SELECT run.status, run.run_id, run.started_at + run.duration_seconds * interval '1 second' AS ended
                    {{finished}}
                    ORDER BY 3 DESC NULLS LAST, 2 DESC
                    LIMIT $8
                ) AS newest
            ) AS latest ON true
            """);

        command.Parameters.AddWithValue(query.From);
        command.Parameters.AddWithValue(query.To);
        command.Parameters.AddWithValue(JobRuns.NameOf(query.Source));
        command.Parameters.Add(Texts(query.Open.Select(job => job.Environment)));
        command.Parameters.Add(Texts(query.Open.Select(job => (string?)AlertSubject.KindNameOf(job.Block.Kind))));
        command.Parameters.Add(Texts(query.Open.Select(job => (string?)job.Block.Name)));
        command.Parameters.Add(Texts(query.Open.Select(job => (string?)job.Name)));
        command.Parameters.AddWithValue(query.Runs);
        command.Parameters.AddWithValue(query.RanSince);

        return command;
    }

    private static NpgsqlParameter Texts(IEnumerable<string?> values) => new()
    {
        NpgsqlDbType = NpgsqlDbType.Array | NpgsqlDbType.Text,
        Value = values.ToArray(),
    };
}
