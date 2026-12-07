namespace Veyra.Core.LogQueries;

/// <summary>
/// How an indexed property's values are kept in its index (ADR 0060, section 4), which decides the terms it serves.
/// </summary>
public enum LogPropertyKind
{
    /// <summary>
    /// By their characters: equality, lists, prefixes such as <c>pay*</c>, and comparisons with text.
    /// </summary>
    Text,

    /// <summary>As numbers: comparisons with a number, such as <c>Elapsed&gt;2000</c>.</summary>
    Number,
}
