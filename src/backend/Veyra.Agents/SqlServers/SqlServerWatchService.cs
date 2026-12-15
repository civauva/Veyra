using System.Security.Claims;
using Veyra.Agents.Integrations;
using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Settings;
using Veyra.Core.Telemetry;

namespace Veyra.Agents.SqlServers;

/// <summary>
/// Starts, extends, and stops watching a SQL Server (ADR 0085). A watch reaches the agent with its next poll, because
/// its configuration is built from what is stored here, and ends by itself after <see cref="SqlServerWatches.Length"/>.
/// </summary>
/// <param name="servers">The servers agents read, found by name as the Live tab names them.</param>
/// <param name="watches">Where watches are stored.</param>
/// <param name="history">The settings history, which records who started and stopped a watch.</param>
/// <param name="clock">The current time.</param>
internal sealed class SqlServerWatchService(
    SqlServerStore servers,
    SqlServerWatchStore watches,
    IMonitoringHistory history,
    TimeProvider clock)
{
    /// <summary>The engine a SQL Server's pages name it under.</summary>
    public const string Engine = "microsoft.sql_server";

    /// <summary>The field a watch touches, in the settings history.</summary>
    public const string Field = "watch";

    /// <summary>A server's watch as its Live tab shows it.</summary>
    /// <param name="name">The server's name.</param>
    /// <param name="scope">What the person may see (ADR 0047).</param>
    /// <param name="cancellationToken">Cancels the query.</param>
    /// <returns>
    /// The server and its running watch, or <see langword="null"/> when no agent reads a server of that name the
    /// person sees.
    /// </returns>
    public async Task<SqlServerWatchView?> FindAsync(string name, ReadScope scope, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(scope);

        if (await ServerAsync(name, scope, cancellationToken) is not { } server)
        {
            return null;
        }

        var watch = await watches.FindAsync(server.Id, cancellationToken);

        return new SqlServerWatchView(server, watch is not null && watch.RunsAt(clock.GetUtcNow()) ? watch : null);
    }

    /// <summary>
    /// Starts watching a server, or extends its watch to <see cref="SqlServerWatches.Length"/> from now.
    /// </summary>
    /// <param name="name">The server's name.</param>
    /// <param name="scope">What the person may see (ADR 0047).</param>
    /// <param name="by">Who starts it, for the watch and the settings history.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The server with its watch, or <see langword="null"/> as for <see cref="FindAsync"/>.</returns>
    /// <exception cref="AgentsValidationException">The server's live view is switched off.</exception>
    public async Task<SqlServerWatchView?> StartAsync(
        string name,
        ReadScope scope,
        ClaimsPrincipal by,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(scope);
        ArgumentNullException.ThrowIfNull(by);

        if (await ServerAsync(name, scope, cancellationToken) is not { } server)
        {
            return null;
        }

        if (!ReadsLive(server))
        {
            throw new AgentsValidationException(
                $"{server.Name} does not read Activity and blocking. Switch it on in the server's settings first.");
        }

        var now = clock.GetUtcNow();
        var running = await watches.FindAsync(server.Id, cancellationToken) is { } earlier && earlier.RunsAt(now);
        var watch = new SqlServerWatch(server.Id, now, NameOf(by), now + SqlServerWatches.Length);

        await watches.SaveAsync(watch, cancellationToken);
        await history.RecordAsync(
            new MonitoringChange(
                MonitoringSubject.SqlServer,
                server.Name,
                MonitoringChangeKind.Changed,
                [Field],
                running ? "watched" : "not watched",
                $"watched every {SqlServerWatches.IntervalSeconds} s for {SqlServerWatches.Length.TotalMinutes:0} min"),
            by,
            cancellationToken);

        return new SqlServerWatchView(server, watch);
    }

    /// <summary>Stops watching a server at once.</summary>
    /// <param name="name">The server's name.</param>
    /// <param name="scope">What the person may see (ADR 0047).</param>
    /// <param name="by">Who stops it, for the settings history.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The server without a watch, or <see langword="null"/> as for <see cref="FindAsync"/>.</returns>
    public async Task<SqlServerWatchView?> StopAsync(
        string name,
        ReadScope scope,
        ClaimsPrincipal by,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(scope);
        ArgumentNullException.ThrowIfNull(by);

        if (await ServerAsync(name, scope, cancellationToken) is not { } server)
        {
            return null;
        }

        var running = await watches.FindAsync(server.Id, cancellationToken) is { } watch
            && watch.RunsAt(clock.GetUtcNow());

        await watches.RemoveAsync(server.Id, cancellationToken);

        if (running)
        {
            await history.RecordAsync(
                new MonitoringChange(
                    MonitoringSubject.SqlServer,
                    server.Name,
                    MonitoringChangeKind.Changed,
                    [Field],
                    "watched",
                    "not watched"),
                by,
                cancellationToken);
        }

        return new SqlServerWatchView(server, null);
    }

    /// <summary>Whether the server's agent reads its live view at all, which a watch makes faster.</summary>
    /// <param name="server">The server.</param>
    /// <returns>True when Activity and blocking is switched on.</returns>
    public static bool ReadsLive(SqlServer server)
    {
        ArgumentNullException.ThrowIfNull(server);

        return SqlServerModules.ChoiceOf(server.Choices, SqlServerModules.ModuleOf(SqlServerWatches.Receiver)).Enabled;
    }

    // The server of that name, when the person sees it: a server outside their scope answers as one Veyra does not
    // know, so its name is not confirmed.
    private async Task<SqlServer?> ServerAsync(string name, ReadScope scope, CancellationToken cancellationToken)
    {
        var server = (await servers.ListAsync(cancellationToken))
            .Select(entry => entry.Server)
            .FirstOrDefault(entry => string.Equals(entry.Name, name, StringComparison.Ordinal));

        return server is not null
            && scope.SeesBlock(
                AlertBlockKind.Database,
                server.Environment,
                TelemetryBlock.Database(Engine, server.Name).Name)
            ? server
            : null;
    }

    private static string NameOf(ClaimsPrincipal by) =>
        by.FindFirstValue(ClaimTypes.Name) is { Length: > 0 } name ? name : by.Identity?.Name ?? "someone";
}
