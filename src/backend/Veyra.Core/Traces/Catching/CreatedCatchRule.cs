namespace Veyra.Core.Traces.Catching;

/// <summary>A catch rule just made (ADR 0086), with the one-time code of a rule for one browser.</summary>
/// <param name="Rule">The rule.</param>
/// <param name="Code">
/// For a rule of one browser, the catch code its link carries; shown once and never stored. Null otherwise.
/// </param>
public sealed record CreatedCatchRule(CatchRule Rule, string? Code);
