using Veyra.Core.LogQueries;

namespace Veyra.Query.Logs;

/// <summary>
/// An indexed property (ADR 0063): how it was chosen and why, how it is used, and what its indexes cost.
/// </summary>
/// <param name="Name">The attribute's key.</param>
/// <param name="Kind">How its values are indexed: <c>Text</c> or <c>Number</c>.</param>
/// <param name="Pinned">Whether an Admin pinned it; otherwise Veyra chose it from the queries people run.</param>
/// <param name="Reason">Why Veyra chose it; <see langword="null"/> when pinned.</param>
/// <param name="AddedAt">When it was chosen or pinned.</param>
/// <param name="AddedBy">Who pinned it; <c>Veyra</c> for a property chosen automatically.</param>
/// <param name="DaysIndexed">The days of logs that have its index; its terms are indexed on ranges within them.</param>
/// <param name="Days">The days of logs kept.</param>
/// <param name="Bytes">The room its indexes take on disk.</param>
/// <param name="DaysUsed">The days of the last week on which queries used it.</param>
/// <param name="Queries">The queries of the last week that used it.</param>
public sealed record LogPropertyResponse(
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
