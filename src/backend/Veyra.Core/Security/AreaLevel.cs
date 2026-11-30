namespace Veyra.Core.Security;

/// <summary>How far a person may go in an area (ADR 0047), in order: each level includes the one before.</summary>
public enum AreaLevel
{
    /// <summary>The area does not open.</summary>
    None = 0,

    /// <summary>The area opens to read.</summary>
    View = 1,

    /// <summary>The area opens to read and change.</summary>
    Edit = 2,
}
