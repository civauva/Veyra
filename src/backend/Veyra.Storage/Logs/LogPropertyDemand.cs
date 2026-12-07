using Veyra.Core.LogQueries;

namespace Veyra.Storage.Logs;

/// <summary>
/// What queries asked of one property over the last week (ADR 0063, section 1), which the choice ranks.
/// </summary>
/// <param name="Name">The property.</param>
/// <param name="Kind">The kind used most over the last 30 days.</param>
/// <param name="DaysUsed">The days of the last 7 on which a query used it.</param>
/// <param name="Queries">The queries of the last 7 days that used it.</param>
/// <param name="MostRefusals">The most refusals on one day of the last 7.</param>
/// <param name="CheckedRecords">The records those queries checked one by one, or would have.</param>
/// <param name="LastUsed">The last day a query used it, within the last 30.</param>
internal sealed record LogPropertyDemand(
    string Name,
    LogPropertyKind Kind,
    int DaysUsed,
    long Queries,
    int MostRefusals,
    long CheckedRecords,
    DateOnly LastUsed)
{
    /// <summary>
    /// Whether it may be indexed: searched on at least two of the last seven days, or refused at least three times in
    /// one, so a team that has just moved gets its index the same hour.
    /// </summary>
    public bool Qualifies =>
        DaysUsed >= LogPropertyChooser.QualifyingDays || MostRefusals >= LogPropertyChooser.QualifyingRefusals;
}
