namespace Veyra.Agents.SqlServers;

/// <summary>
/// The bounds of watching a SQL Server now (ADR 0085), chosen so a watch costs the server little: only the live read
/// runs more often, and only for a while.
/// </summary>
internal static class SqlServerWatches
{
    /// <summary>The template's receiver a watch reads more often: the live view's sessions.</summary>
    public const string Receiver = "sqlquery/live";

    /// <summary>How often the agent reads the live view while the server is watched.</summary>
    public const int IntervalSeconds = 5;

    /// <summary>How long a watch lasts from when it was started or last extended.</summary>
    public static readonly TimeSpan Length = TimeSpan.FromMinutes(10);
}
