namespace Veyra.Core.LogQueries;

/// <summary>
/// Sorts a query's terms into those found through an index or the counts and those checked on each record the indexed
/// terms found (ADR 0060, section 3). The checked ones are what can make a query slow, so the planner bounds the
/// records they step over before any SQL is run.
/// </summary>
public static class LogQueryKinds
{
    private static readonly IReadOnlyDictionary<string, LogPropertyKind> _none =
        new Dictionary<string, LogPropertyKind>(StringComparer.Ordinal);

    /// <summary>Whether a term is found through an index or the counts.</summary>
    /// <param name="term">The term.</param>
    /// <param name="indexed">The properties an Admin indexed (section 4), if any.</param>
    /// <returns>
    /// <see langword="false"/> for <c>!=</c>, wildcards, and comparisons on a property that is not indexed.
    /// </returns>
    public static bool IsIndexed(LogQueryTerm term, IReadOnlyDictionary<string, LogPropertyKind>? indexed = null)
    {
        ArgumentNullException.ThrowIfNull(term);

        if (term.Op == LogQueryTerm.IsNot)
        {
            return false;
        }

        return term.Field switch
        {
            // Every level is in the counts; phrases are checked after their words, as they always were.
            LogQueryField.Level or LogQueryField.Stack => true,
            LogQueryField.Attribute when term.Op is LogQueryTerm.Has => true,
            LogQueryField.Attribute when term.Wildcard || IsComparison(term.Op) => Serves(term, indexed ?? _none),
            _ => !term.Wildcard,
        };
    }

    /// <summary>
    /// Whether an indexed property's own index serves a term on it: a text index serves equality, lists, prefixes, and
    /// comparisons with text; a number index serves comparisons with a number.
    /// </summary>
    /// <param name="term">The term on a property.</param>
    /// <param name="indexed">The properties an Admin indexed.</param>
    /// <returns><see langword="true"/> when the term reads the property's index.</returns>
    public static bool Serves(LogQueryTerm term, IReadOnlyDictionary<string, LogPropertyKind> indexed)
    {
        ArgumentNullException.ThrowIfNull(term);
        ArgumentNullException.ThrowIfNull(indexed);

        if (term.Field != LogQueryField.Attribute || term.Op is LogQueryTerm.IsNot or LogQueryTerm.Has
            || !indexed.TryGetValue(term.Key!, out var kind))
        {
            return false;
        }

        if (term.Wildcard)
        {
            // An index finds a prefix; a pattern that starts with a wildcard would read all of it.
            return kind == LogPropertyKind.Text && !term.Value.StartsWith('*');
        }

        if (!IsComparison(term.Op))
        {
            // Equality and lists match by characters, as the containment they otherwise use does.
            return kind == LogPropertyKind.Text;
        }

        return LogQueryNumbers.TryParse(term.Value, out _)
            ? kind == LogPropertyKind.Number
            : kind == LogPropertyKind.Text;
    }

    /// <summary>Whether any part of a condition is checked on each record rather than found through an index.</summary>
    /// <param name="node">The condition.</param>
    /// <param name="indexed">The properties an Admin indexed, if any.</param>
    /// <returns><see langword="true"/> when the condition has a <c>NOT</c> or a checked term.</returns>
    public static bool HasChecked(
        LogQueryNode node,
        IReadOnlyDictionary<string, LogPropertyKind>? indexed = null) => node switch
        {
            LogQueryAnd and => and.Operands.Any(operand => HasChecked(operand, indexed)),
            LogQueryOr or => or.Operands.Any(operand => HasChecked(operand, indexed)),
            LogQueryNot => true,
            LogQueryTerm term => !IsIndexed(term, indexed),
            _ => throw new ArgumentOutOfRangeException(nameof(node), node, "Unknown part of a log query."),
        };

    /// <summary>
    /// The part of a condition the indexes answer, which bounds every record the whole condition can match: checked
    /// parts are left out of an <c>AND</c>, and an <c>OR</c> with a branch the indexes cannot bound, or a <c>NOT</c>,
    /// is left out whole.
    /// </summary>
    /// <param name="node">The condition.</param>
    /// <param name="indexed">The properties an Admin indexed, if any.</param>
    /// <returns>The indexed part, or <see langword="null"/> when nothing of it is indexed.</returns>
    public static LogQueryNode? IndexedPart(
        LogQueryNode node,
        IReadOnlyDictionary<string, LogPropertyKind>? indexed = null)
    {
        switch (node)
        {
            case LogQueryAnd and:
                var parts = and.Operands
                    .Select(operand => IndexedPart(operand, indexed))
                    .OfType<LogQueryNode>()
                    .ToList();

                return parts.Count switch
                {
                    0 => null,
                    1 => parts[0],
                    _ => new LogQueryAnd(parts, and.Start, and.End),
                };

            case LogQueryOr or:
                var branches = or.Operands.Select(operand => IndexedPart(operand, indexed)).ToList();

                return branches.Any(branch => branch is null)
                    ? null
                    : new LogQueryOr(branches!, or.Start, or.End);

            case LogQueryNot:
                return null;

            case LogQueryTerm term:
                return IsIndexed(term, indexed) ? term : null;

            default:
                throw new ArgumentOutOfRangeException(nameof(node), node, "Unknown part of a log query.");
        }
    }

    /// <summary>
    /// The properties compared or matched with a wildcard that are not indexed, which an Admin could index to make the
    /// query fast.
    /// </summary>
    /// <param name="node">The condition.</param>
    /// <param name="indexed">The properties an Admin indexed, if any.</param>
    /// <returns>The keys, each once, in the order of the query.</returns>
    public static IReadOnlyList<string> CheckedProperties(
        LogQueryNode node,
        IReadOnlyDictionary<string, LogPropertyKind>? indexed = null)
    {
        ArgumentNullException.ThrowIfNull(node);

        return node.Terms()
            .Where(term => term.Field == LogQueryField.Attribute
                && (term.Wildcard || IsComparison(term.Op))
                && !IsIndexed(term, indexed))
            .Select(term => term.Key!)
            .Distinct(StringComparer.Ordinal)
            .ToList();
    }

    private static bool IsComparison(string? op) =>
        op is LogQueryTerm.Above or LogQueryTerm.AtLeast or LogQueryTerm.Below or LogQueryTerm.AtMost;
}
