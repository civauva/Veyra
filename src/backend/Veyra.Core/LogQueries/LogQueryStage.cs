namespace Veyra.Core.LogQueries;

/// <summary>
/// What a query counts after its terms, written after <c>|</c> (ADR 0060 section 1): <c>count by</c> one or two
/// fields, a measure of a numeric property, or both, such as <c>| count by service, p95 of Elapsed</c>.
/// </summary>
/// <remarks>
/// A search lists the lines the terms match and leaves the stage to the groups (<c>GET /api/v1/logs/groups</c>).
/// Rules on log queries take no stage: they count lines already.
/// </remarks>
/// <param name="GroupBy">The fields counted by, in order; empty for a measure alone.</param>
/// <param name="Measure">The measure, or <see langword="null"/> to count lines.</param>
/// <param name="Start">Where the stage starts in the query, at its <c>|</c>.</param>
/// <param name="End">Where it ends, exclusive.</param>
public sealed record LogQueryStage(
    IReadOnlyList<LogQueryStageField> GroupBy,
    LogQueryMeasure? Measure,
    int Start,
    int End)
{
    /// <summary>The most fields a stage counts by.</summary>
    public const int MaxFields = 2;

    /// <summary>
    /// The stage's properties as the terms of a search that uses them, so a grouping counts towards what Veyra indexes
    /// (ADR 0063) as a search on the same properties does: a property counted by as a prefix of its text, a
    /// measured property as a comparison with a number.
    /// </summary>
    /// <returns>The terms, or <see langword="null"/> when the stage uses no property.</returns>
    public LogQueryNode? Uses()
    {
        var terms = GroupBy
            .Where(field => field.Field == LogQueryField.Attribute)
            .Select(field => (LogQueryNode)new LogQueryTerm(
                LogQueryField.Attribute,
                LogQueryTerm.Is,
                "a*",
                field.Start,
                field.End,
                field.Name)
            { Wildcard = true })
            .ToList();

        if (Measure is { Field: { Field: LogQueryField.Attribute } measured })
        {
            terms.Add(new LogQueryTerm(
                LogQueryField.Attribute,
                LogQueryTerm.AtLeast,
                "0",
                measured.Start,
                measured.End,
                measured.Name));
        }

        return terms.Count switch
        {
            0 => null,
            1 => terms[0],
            _ => new LogQueryAnd(terms, Start, End),
        };
    }
}
