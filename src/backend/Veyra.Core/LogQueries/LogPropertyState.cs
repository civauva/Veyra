namespace Veyra.Core.LogQueries;

/// <summary>
/// Where a property stands in the choice of indexed properties (ADR 0063), as a refused query's hint says.
/// </summary>
public enum LogPropertyState
{
    /// <summary>Indexed, but not yet on every day of the range: the newest days are built first.</summary>
    Building,

    /// <summary>Indexed as the other kind, so this term is checked: a number index serves only numbers.</summary>
    IndexedAsOtherKind,

    /// <summary>Qualified, but the budget is full.</summary>
    NextInLine,

    /// <summary>Not searched enough yet to qualify.</summary>
    NotYet,

    /// <summary>An Admin forbade indexing it.</summary>
    Forbidden,

    /// <summary>The budget leaves no room for automatic properties; only pinned ones are indexed.</summary>
    Off,
}
