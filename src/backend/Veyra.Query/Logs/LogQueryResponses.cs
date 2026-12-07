using Veyra.Core.LogQueries;

namespace Veyra.Query.Logs;

/// <summary>A parsed log query as the API answers it.</summary>
internal static class LogQueryResponses
{
    /// <summary>The terms of a parse, in the order written.</summary>
    /// <param name="parse">The parse.</param>
    /// <returns>The terms.</returns>
    public static IReadOnlyList<LogQueryTermResponse> Terms(LogQueryParse parse)
    {
        ArgumentNullException.ThrowIfNull(parse);

        return parse.Terms.Select(Term).ToList();
    }

    /// <summary>The tree of a parse, with each term by its index in <see cref="Terms"/>.</summary>
    /// <param name="parse">The parse.</param>
    /// <returns>The tree; <see langword="null"/> for an empty query.</returns>
    public static LogQueryNodeResponse? Tree(LogQueryParse parse)
    {
        ArgumentNullException.ThrowIfNull(parse);

        if (parse.Root is not { } root)
        {
            return null;
        }

        var indexes = new Dictionary<LogQueryTerm, int>(ReferenceEqualityComparer.Instance);

        for (var index = 0; index < parse.Terms.Count; index++)
        {
            indexes[parse.Terms[index]] = index;
        }

        return Node(root, indexes);
    }

    /// <summary>The whole answer of <c>GET /api/v1/logs/parse</c>.</summary>
    /// <param name="parse">The parse.</param>
    /// <returns>The answer.</returns>
    public static LogQueryParseResponse Parse(LogQueryParse parse) =>
        new(Terms(parse), Tree(parse), parse.IsPlain) { Stage = parse.Stage is { } stage ? Stage(stage) : null };

    /// <summary>A stage as the API returns it.</summary>
    /// <param name="stage">The stage.</param>
    /// <returns>The response.</returns>
    public static LogQueryStageResponse Stage(LogQueryStage stage)
    {
        ArgumentNullException.ThrowIfNull(stage);

        return new LogQueryStageResponse(
            [.. stage.GroupBy.Select(Field)],
            stage.Measure is { } measure
                ? new LogQueryMeasureResponse(
                    measure.Kind.ToString().ToLowerInvariant(),
                    Field(measure.Field),
                    measure.Start,
                    measure.End)
                : null,
            stage.Start,
            stage.End);
    }

    private static LogQueryStageFieldResponse Field(LogQueryStageField field) =>
        new(field.Field.ToString().ToLowerInvariant(), field.Name, field.Start, field.End);

    private static LogQueryTermResponse Term(LogQueryTerm term) =>
        new(term.Field.ToString().ToLowerInvariant(), term.Op, term.Value, term.Start, term.End, term.Key)
        {
            Values = term.Values,
            Wildcard = term.Wildcard,
            Negated = term.Negated,
            Alternative = term.Alternative,
        };

    private static LogQueryNodeResponse Node(LogQueryNode node, Dictionary<LogQueryTerm, int> indexes) => node switch
    {
        LogQueryTerm term => new LogQueryNodeResponse("term", term.Start, term.End, null, indexes[term]),
        LogQueryNot not => new LogQueryNodeResponse("not", not.Start, not.End, [Node(not.Operand, indexes)], null),
        LogQueryAnd and => new LogQueryNodeResponse(
            "and",
            and.Start,
            and.End,
            and.Operands.Select(operand => Node(operand, indexes)).ToList(),
            null),
        LogQueryOr or => new LogQueryNodeResponse(
            "or",
            or.Start,
            or.End,
            or.Operands.Select(operand => Node(operand, indexes)).ToList(),
            null),
        _ => throw new ArgumentOutOfRangeException(nameof(node), node, "Unknown part of a log query."),
    };
}
