namespace Veyra.Agents.SqlServers;

/// <summary>A SQL Server with its running watch (ADR 0085).</summary>
/// <param name="Server">The server.</param>
/// <param name="Watch">Its watch while it runs; <see langword="null"/> when it is not watched.</param>
internal sealed record SqlServerWatchView(SqlServer Server, SqlServerWatch? Watch);
