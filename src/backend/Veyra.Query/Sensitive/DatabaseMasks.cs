using Veyra.Core.Security;
using Veyra.Query.Blocking.Api;
using Veyra.Query.Live.Api;
using Veyra.Query.Metrics.Api;
using Veyra.Query.Queries.Api;
using Veyra.Query.Server.Api;
using Veyra.Query.ServerOverview.Api;

namespace Veyra.Query.Sensitive;

/// <summary>
/// Masks the statement text of a database server's screens for a person whose teams hide SQL text (ADR 0047). The names
/// Veyra derives from a statement, such as "Update of Orders by CustomerId", its advice, and its scripts stay: they are
/// Veyra's words, not the statement. SQL Server's job and error messages quote statements, so they are masked too.
/// </summary>
internal static class DatabaseMasks
{
    /// <summary>The Queries tab as the person may see it.</summary>
    /// <param name="queries">The tab as built.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The tab, masked.</returns>
    public static QueriesResponse Hide(QueriesResponse queries, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(queries);
        ArgumentNullException.ThrowIfNull(access);

        return access.ShowSqlText
            ? queries
            : queries with
            {
                Statements = [.. queries.Statements.Select(Hide)],
                Busiest = queries.Busiest is { } busiest ? Hide(busiest) : null,
            };
    }

    /// <summary>A statement's page as the person may see it.</summary>
    /// <param name="query">The page as built.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The page, masked.</returns>
    public static QueryResponse Hide(QueryResponse query, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(query);
        ArgumentNullException.ThrowIfNull(access);

        return access.ShowSqlText
            ? query
            : query with { Text = SensitiveData.Hidden, Totals = Hide(query.Totals) };
    }

    /// <summary>The Live tab as the person may see it.</summary>
    /// <param name="live">The tab as built.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The tab, masked.</returns>
    public static LiveResponse Hide(LiveResponse live, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(live);
        ArgumentNullException.ThrowIfNull(access);

        return access.ShowSqlText
            ? live
            : live with
            {
                Sessions = [.. live.Sessions.Select(Hide)],
                Chained = [.. live.Chained.Select(Hide)],
            };
    }

    /// <summary>The Blocking tab as the person may see it.</summary>
    /// <param name="blocking">The tab as built.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The tab, masked.</returns>
    public static BlockingResponse Hide(BlockingResponse blocking, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(blocking);
        ArgumentNullException.ThrowIfNull(access);

        return access.ShowSqlText
            ? blocking
            : blocking with
            {
                Episodes =
                [
                    .. blocking.Episodes.Select(episode => episode with
                    {
                        HeadText = SensitiveData.Text(episode.HeadText, false),
                    }),
                ],
                Deadlocks = [.. blocking.Deadlocks.Select(deadlock => Hide(deadlock, access))],
            };
    }

    /// <summary>
    /// A deadlock as the person may see it, on the Blocking tab or behind its victim's log line (ADR 0062): its
    /// processes name their statements.
    /// </summary>
    /// <param name="deadlock">The deadlock as read.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The deadlock, masked.</returns>
    public static DeadlockResponse Hide(DeadlockResponse deadlock, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(deadlock);
        ArgumentNullException.ThrowIfNull(access);

        return access.ShowSqlText
            ? deadlock
            : deadlock with
            {
                Processes =
                [
                    .. deadlock.Processes.Select(process => process with
                    {
                        Text = SensitiveData.Text(process.Text, false),
                    }),
                ],
            };
    }

    /// <summary>A server's overview as the person may see it: its blocking chains name their statements.</summary>
    /// <param name="overview">The overview as built.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The overview, masked.</returns>
    public static ServerOverviewResponse Hide(ServerOverviewResponse overview, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(overview);
        ArgumentNullException.ThrowIfNull(access);

        return access.ShowSqlText
            ? overview
            : overview with
            {
                Blocking = overview.Blocking with
                {
                    Chains =
                    [
                        .. overview.Blocking.Chains.Select(chain => chain with
                        {
                            Statement = SensitiveData.Text(chain.Statement, false),
                        }),
                    ],
                },
            };
    }

    /// <summary>A server's metrics as the person may see them: its running and top queries.</summary>
    /// <param name="metrics">The metrics as built.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The metrics, masked.</returns>
    public static DatabaseMetricsResponse Hide(DatabaseMetricsResponse metrics, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(metrics);
        ArgumentNullException.ThrowIfNull(access);

        return access.ShowSqlText
            ? metrics
            : metrics with
            {
                Running = [.. metrics.Running.Select(one => one with { Text = SensitiveData.Text(one.Text, false) })],
                TopQueries =
                [
                    .. metrics.TopQueries.Select(one => one with { Text = SensitiveData.Text(one.Text, false) }),
                ],
            };
    }

    /// <summary>A server's SQL Agent jobs as the person may see them: their messages quote statements.</summary>
    /// <param name="jobs">The jobs as built.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The jobs, masked.</returns>
    public static JobsResponse Hide(JobsResponse jobs, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(jobs);
        ArgumentNullException.ThrowIfNull(access);

        return access.ShowSqlText
            ? jobs
            : jobs with
            {
                Jobs =
                [
                    .. jobs.Jobs.Select(job => job with
                    {
                        Runs =
                        [
                            .. job.Runs.Select(run => run with
                            {
                                Message = SensitiveData.Text(run.Message, false),
                                Steps =
                                [
                                    .. run.Steps.Select(step => step with
                                    {
                                        Message = SensitiveData.Text(step.Message, false),
                                    }),
                                ],
                            }),
                        ],
                    }),
                ],
            };
    }

    /// <summary>A server's events as the person may see them: SQL Server's messages quote statements.</summary>
    /// <param name="events">The events as built.</param>
    /// <param name="access">The person's access.</param>
    /// <returns>The events, masked.</returns>
    public static IReadOnlyList<EventResponse> Hide(IReadOnlyList<EventResponse> events, CallerAccess access)
    {
        ArgumentNullException.ThrowIfNull(events);
        ArgumentNullException.ThrowIfNull(access);

        return access.ShowSqlText
            ? events
            : [.. events.Select(one => one with { Message = SensitiveData.Text(one.Message, false) })];
    }

    private static QueryRowResponse Hide(QueryRowResponse row) =>
        row with { Text = SensitiveData.Text(row.Text, false) };

    private static LiveSessionResponse Hide(LiveSessionResponse session) =>
        session with { Text = SensitiveData.Text(session.Text, false) };
}
