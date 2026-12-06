namespace Veyra.Core.Activity;

/// <summary>
/// A figure of the statements that waited that the live view's reads hold, so the store sorts and cuts by it (ADR 0058).
/// Runs, and the average wait per run, come from the statements' own figures instead.
/// </summary>
public enum WaitedColumn
{
    /// <summary>The time waited, each read counting at most the time between reads.</summary>
    Waited,

    /// <summary>The longest single wait seen.</summary>
    Longest,

    /// <summary>How many sessions waited on the statement.</summary>
    Sessions,

    /// <summary>How many plans the waiting reads ran.</summary>
    Plans,
}
