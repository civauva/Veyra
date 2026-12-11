namespace Veyra.Core.Metrics.Health;

/// <summary>
/// The figures alert rules judge metrics by: disks and request latency (ADR 0012). The Query module implements it with
/// the code behind the Metrics screens and the home, so an alert and the screen it links to agree; the Alerting module
/// reads it.
/// </summary>
public interface IMetricHealth
{
    /// <summary>Lists every watched disk of every host that sent host metrics within the last 15 minutes.</summary>
    /// <remarks>
    /// Pseudo and read-only file systems are left out, and a device mounted at several places is one disk.
    /// </remarks>
    /// <param name="now">The current time.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The disks, in no particular order.</returns>
    Task<IReadOnlyList<DiskHealth>> ListDisksAsync(DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>
    /// Measures the request latency of every service that sent request durations within the last 15 minutes, over the
    /// last five minutes.
    /// </summary>
    /// <param name="now">The current time.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>One entry per service and environment, in no particular order.</returns>
    Task<IReadOnlyList<ServiceLatency>> ListLatenciesAsync(DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>
    /// Lists every database server that sent metrics within the last 15 minutes, with what the database rules judge
    /// (ADR 0018).
    /// </summary>
    /// <param name="now">The current time.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The servers.</returns>
    Task<IReadOnlyList<DatabaseHealth>> ListDatabasesAsync(DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>
    /// Lists every Docker container that sent metrics within the last 15 minutes, with what the container rules judge
    /// (ADR 0018).
    /// </summary>
    /// <param name="now">The current time.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>One entry per container and host, in no particular order.</returns>
    Task<IReadOnlyList<ContainerHealth>> ListContainersAsync(DateTimeOffset now, CancellationToken cancellationToken);

    /// <summary>
    /// Measures every database server that sent a read of its live view within the last two minutes, with the figures
    /// the catalog rules judge (ADR 0020).
    /// </summary>
    /// <param name="now">The current time.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The figures, in no particular order.</returns>
    Task<IReadOnlyList<DatabaseMeasure>> ListDatabaseMeasuresAsync(
        DateTimeOffset now,
        CancellationToken cancellationToken);

    /// <summary>
    /// Lists the errors a database server's error rule counts over a period (VEY-61): its severe errors, memory
    /// errors, or failed logins, newest first.
    /// </summary>
    /// <param name="server">The server's block, such as <c>microsoft.sql_server sql-prod-01</c>.</param>
    /// <param name="measure">
    /// The rule's measure: <c>severe-errors</c>, <c>memory-errors</c>, or <c>login-failures</c>; any other lists
    /// nothing.
    /// </param>
    /// <param name="periodStart">The start of the period.</param>
    /// <param name="periodEnd">The end of the period.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The errors; empty when there are none, or the server sends no events.</returns>
    Task<IReadOnlyList<ServerError>> ListServerErrorsAsync(
        string server,
        string measure,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        CancellationToken cancellationToken);

    /// <summary>
    /// Reads what a low-memory alert's page shows of a database server's machine and memory over a period (VEY-106).
    /// </summary>
    /// <param name="server">The server's block, such as <c>microsoft.sql_server sql-prod-01</c>.</param>
    /// <param name="periodStart">The start of the period.</param>
    /// <param name="periodEnd">The end of the period.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The picture; without figures when the server sends none.</returns>
    Task<MemoryPicture> ReadMemoryAsync(
        string server,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        CancellationToken cancellationToken);

    /// <summary>Reads the share of one disk in use over a period.</summary>
    /// <param name="host">The host.</param>
    /// <param name="mountpoint">The disk's mount point.</param>
    /// <param name="periodStart">The start of the period.</param>
    /// <param name="periodEnd">The end of the period.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The history; without points when the disk sent nothing in the period.</returns>
    Task<DiskHistory> ReadDiskAsync(
        string host,
        string mountpoint,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        CancellationToken cancellationToken);

    /// <summary>Reads a service's request durations over a period.</summary>
    /// <param name="service">The service.</param>
    /// <param name="environment">Its environment, or <see langword="null"/> for every environment.</param>
    /// <param name="periodStart">The start of the period.</param>
    /// <param name="periodEnd">The end of the period.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The history; without points when the service sent nothing in the period.</returns>
    Task<LatencyHistory> ReadLatencyAsync(
        string service,
        string? environment,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        CancellationToken cancellationToken);

    /// <summary>
    /// What each database server waited on most over a period, idle background waits left out: the servers that
    /// waited longest first, each with its top wait types (VEY-123).
    /// </summary>
    /// <param name="periodStart">The start of the period.</param>
    /// <param name="periodEnd">The end of the period.</param>
    /// <param name="perServer">The most wait types named per server.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The servers that waited, the longest first.</returns>
    Task<IReadOnlyList<DatabaseWaits>> ListTopWaitsAsync(
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        int perServer,
        CancellationToken cancellationToken);

    /// <summary>The SQL Agent jobs that were late at some time in a period (VEY-123).</summary>
    /// <param name="periodStart">The start of the period.</param>
    /// <param name="periodEnd">The end of the period.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The late jobs, by server and name.</returns>
    Task<IReadOnlyList<LateAgentJob>> ListLateJobsAsync(
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        CancellationToken cancellationToken);

    /// <summary>
    /// A service's slowest route over a period among every route it has, not only its busiest, that answered enough
    /// requests to count (VEY-123).
    /// </summary>
    /// <param name="service">The service.</param>
    /// <param name="environment">Its environment, or <see langword="null"/> for every environment.</param>
    /// <param name="periodStart">The start of the period.</param>
    /// <param name="periodEnd">The end of the period.</param>
    /// <param name="leastRequests">The fewest requests a route needs in the period.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>The route, or <see langword="null"/> when none has enough requests or durations are not sent.</returns>
    Task<SlowRoute?> ReadSlowestRouteAsync(
        string service,
        string? environment,
        DateTimeOffset periodStart,
        DateTimeOffset periodEnd,
        long leastRequests,
        CancellationToken cancellationToken);
}
