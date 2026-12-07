namespace Veyra.Query.Logs;

/// <summary>A field a log query's stage counts by or measures (ADR 0060 section 1).</summary>
/// <param name="Field">
/// <c>service</c>, <c>environment</c>, <c>host</c>, <c>level</c>, or <c>attribute</c> for a record's property.
/// </param>
/// <param name="Name">The field as written; for a property, its name.</param>
/// <param name="Start">Where it starts in the query.</param>
/// <param name="End">Where it ends, exclusive.</param>
public sealed record LogQueryStageFieldResponse(string Field, string Name, int Start, int End);
