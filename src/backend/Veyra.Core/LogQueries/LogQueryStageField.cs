namespace Veyra.Core.LogQueries;

/// <summary>A field a query's stage counts by or measures, where it is written (ADR 0060 section 1).</summary>
/// <param name="Field">What the field is: a service, an environment, a host, a level, or a record attribute.</param>
/// <param name="Name">The field as written; for an attribute, its name, which is matched exactly.</param>
/// <param name="Start">Where the field starts in the query.</param>
/// <param name="End">Where it ends, exclusive.</param>
public sealed record LogQueryStageField(LogQueryField Field, string Name, int Start, int End);
