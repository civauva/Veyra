namespace Veyra.Agents.SqlServers;

/// <summary>
/// A watch on a SQL Server (ADR 0085): its live view is read every few seconds until <see cref="Until"/>.
/// </summary>
/// <param name="ServerId">The server watched.</param>
/// <param name="StartedAt">When it was started or last extended.</param>
/// <param name="StartedBy">Who started or last extended it, by name.</param>
/// <param name="Until">When it ends by itself.</param>
internal sealed record SqlServerWatch(Guid ServerId, DateTimeOffset StartedAt, string StartedBy, DateTimeOffset Until)
{
    /// <summary>Whether the watch still runs at a moment.</summary>
    /// <param name="now">The moment.</param>
    /// <returns>True before it ends.</returns>
    public bool RunsAt(DateTimeOffset now) => Until > now;
}
