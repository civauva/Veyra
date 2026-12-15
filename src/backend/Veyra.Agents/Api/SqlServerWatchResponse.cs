namespace Veyra.Agents.Api;

/// <summary>Whether a SQL Server is watched now (ADR 0085), as its Live tab shows it.</summary>
/// <param name="Server">The server's name.</param>
/// <param name="Available">
/// Whether it can be watched: its agent reads Activity and blocking. When false, <see cref="Reason"/> says why.
/// </param>
/// <param name="Reason">Why it cannot be watched, or <see langword="null"/>.</param>
/// <param name="Watching">Whether a watch runs now.</param>
/// <param name="StartedAt">When the running watch was started or last extended.</param>
/// <param name="StartedBy">Who started or last extended it.</param>
/// <param name="Until">When it ends by itself.</param>
/// <param name="IntervalSeconds">How often the live view is read while it runs.</param>
/// <param name="LengthMinutes">How long a watch lasts from a start or an extension.</param>
public sealed record SqlServerWatchResponse(
    string Server,
    bool Available,
    string? Reason,
    bool Watching,
    DateTimeOffset? StartedAt,
    string? StartedBy,
    DateTimeOffset? Until,
    int IntervalSeconds,
    int LengthMinutes);
