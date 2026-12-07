namespace Veyra.Query.Home;

/// <summary>
/// The state of one block. Set only by alerts, so a lit block always has an alert that explains it (ADR 0007).
/// </summary>
public enum BlockHealth
{
    /// <summary>No alert is open for the block, or only advice, which never counts against health.</summary>
    Ok,

    /// <summary>A warning is open: it needs care, and nobody is harmed if it waits a day (ADR 0061).</summary>
    Warning,

    /// <summary>A critical alert is open: users are hurt or data is at risk now.</summary>
    Critical,

    /// <summary>No data arrived within the expected interval. Not set yet in this version.</summary>
    Unknown,
}
