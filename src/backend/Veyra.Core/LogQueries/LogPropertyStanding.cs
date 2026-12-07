namespace Veyra.Core.LogQueries;

/// <summary>Where a property stands in the choice of indexed properties (ADR 0063, section 6).</summary>
/// <param name="Name">The property.</param>
/// <param name="State">Its state.</param>
/// <param name="Kind">How it is indexed, when it is.</param>
/// <param name="DaysIndexed">The days of logs whose partition has its index, when it is indexed.</param>
/// <param name="Days">The days of logs kept.</param>
/// <param name="DaysUsed">The days of the last week on which queries used it.</param>
public sealed record LogPropertyStanding(
    string Name,
    LogPropertyState State,
    LogPropertyKind? Kind,
    int DaysIndexed,
    int Days,
    int DaysUsed);
