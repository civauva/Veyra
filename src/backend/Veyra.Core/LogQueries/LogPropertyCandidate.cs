namespace Veyra.Core.LogQueries;

/// <summary>A property queries asked for that is not indexed (ADR 0063, section 5), with its figures.</summary>
/// <param name="Name">The property.</param>
/// <param name="Kind">The kind used most.</param>
/// <param name="DaysUsed">The days of the last week on which queries used it.</param>
/// <param name="Queries">The queries of the last week that used it.</param>
/// <param name="MostRefusals">The most refusals on one day of the last week.</param>
/// <param name="CheckedRecords">The records those queries checked one by one, or would have.</param>
/// <param name="Qualifies">Whether it qualifies, so only the budget keeps it out.</param>
public sealed record LogPropertyCandidate(
    string Name,
    LogPropertyKind Kind,
    int DaysUsed,
    long Queries,
    int MostRefusals,
    long CheckedRecords,
    bool Qualifies);
