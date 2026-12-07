namespace Veyra.Core.LogQueries;

/// <summary>A property an Admin forbade indexing (ADR 0063, section 4).</summary>
/// <param name="Name">The property.</param>
/// <param name="At">When.</param>
/// <param name="By">Who.</param>
public sealed record LogPropertyForbidden(string Name, DateTimeOffset At, string By);
