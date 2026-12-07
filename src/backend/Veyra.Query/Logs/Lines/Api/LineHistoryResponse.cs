namespace Veyra.Query.Logs.Lines.Api;

/// <summary>
/// How often the service wrote lines like this one: lines holding the same fixed parts of the message (ADR 0062).
/// </summary>
/// <param name="Query">The query that finds those lines in Explore.</param>
/// <param name="Hours">The 24 hours up to the line's own hour, oldest first, with how many came in each.</param>
/// <param name="Days">The last 14 days, oldest first, with how many came in each.</param>
/// <param name="FirstSeen">When the first of them came in those days, or <see langword="null"/> when none did.</param>
/// <param name="FirstVersion">The service's version on that first line, from <c>service.version</c>.</param>
/// <param name="Version">The service's version on this line.</param>
public sealed record LineHistoryResponse(
    string Query,
    IReadOnlyList<LineCountResponse> Hours,
    IReadOnlyList<LineCountResponse> Days,
    DateTimeOffset? FirstSeen,
    string? FirstVersion,
    string? Version);
