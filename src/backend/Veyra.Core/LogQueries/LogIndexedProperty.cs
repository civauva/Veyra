namespace Veyra.Core.LogQueries;

/// <summary>
/// An indexed property (ADR 0063): pinned by an Admin or chosen by Veyra from the queries people run, with why, what
/// queries asked of it over the last week, and what its indexes cost so far.
/// </summary>
/// <param name="Name">The attribute's key, such as <c>Elapsed</c>.</param>
/// <param name="Kind">How its values are indexed.</param>
/// <param name="Pinned">Whether an Admin pinned it, so it is always indexed.</param>
/// <param name="Reason">Why Veyra chose it, such as "Searched on 5 of the last 7 days, in 412 queries."</param>
/// <param name="AddedAt">When it was chosen or pinned.</param>
/// <param name="AddedBy">Who pinned it; <c>Veyra</c> for a property chosen automatically.</param>
/// <param name="DaysIndexed">The days of logs whose partition has its index.</param>
/// <param name="Days">The days of logs kept; the rest are still being indexed, newest first.</param>
/// <param name="Bytes">The room its indexes take on disk.</param>
/// <param name="DaysUsed">The days of the last week on which queries used it.</param>
/// <param name="Queries">The queries of the last week that used it.</param>
public sealed record LogIndexedProperty(
    string Name,
    LogPropertyKind Kind,
    bool Pinned,
    string? Reason,
    DateTimeOffset AddedAt,
    string AddedBy,
    int DaysIndexed,
    int Days,
    long Bytes,
    int DaysUsed,
    long Queries);
