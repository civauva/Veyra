namespace Veyra.Core.LogQueries;

/// <summary>A query's use of a property that an index on it would serve (ADR 0063, section 1).</summary>
/// <param name="Name">The attribute's key.</param>
/// <param name="Kind">The kind of index the use asks for: a comparison with a number asks for a number.</param>
public sealed record LogPropertyUse(string Name, LogPropertyKind Kind);
