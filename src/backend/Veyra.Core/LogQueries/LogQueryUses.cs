using System.Text;

namespace Veyra.Core.LogQueries;

/// <summary>
/// Finds the properties a query asks an index for (ADR 0063, section 1), so Veyra can choose what to index from the
/// queries people run.
/// </summary>
public static class LogQueryUses
{
    /// <summary>
    /// The uses of properties in a condition: comparisons, and wildcards that do not start with one. Equality, lists,
    /// and <c>has:</c> are found through the attributes' own index, and <c>!=</c> or a leading wildcard would read a
    /// whole index, so they ask nothing of one.
    /// </summary>
    /// <param name="node">The condition.</param>
    /// <returns>Each property and kind once, in the order of the query.</returns>
    public static IReadOnlyList<LogPropertyUse> Of(LogQueryNode node)
    {
        ArgumentNullException.ThrowIfNull(node);

        return node.Terms()
            .Where(term => term.Field == LogQueryField.Attribute && term.Key is not null
                && (IsComparison(term.Op) || (term.Wildcard && term.Op == LogQueryTerm.Is
                    && !term.Value.StartsWith('*'))))
            .Select(term => new LogPropertyUse(
                term.Key!,
                IsComparison(term.Op) && LogQueryNumbers.TryParse(term.Value, out _)
                    ? LogPropertyKind.Number
                    : LogPropertyKind.Text))
            .Distinct()
            .ToList();
    }

    /// <summary>
    /// A key for a condition that ignores where its terms sit in the text, so the same query asked again (the next
    /// page, or the count beside the list) is counted once.
    /// </summary>
    /// <param name="node">The condition.</param>
    /// <returns>The key.</returns>
    public static string KeyOf(LogQueryNode node)
    {
        ArgumentNullException.ThrowIfNull(node);

        var key = new StringBuilder();
        Append(key, node);

        return key.ToString();
    }

    private static void Append(StringBuilder key, LogQueryNode node)
    {
        switch (node)
        {
            case LogQueryAnd and:
                AppendAll(key, "AND(", and.Operands);
                break;

            case LogQueryOr or:
                AppendAll(key, "OR(", or.Operands);
                break;

            case LogQueryNot not:
                key.Append("NOT(");
                Append(key, not.Operand);
                key.Append(')');
                break;

            case LogQueryTerm term:
                key.Append(term.Field).Append('|').Append(term.Key).Append('|').Append(term.Op).Append('|')
                    .Append(term.Wildcard ? '*' : '=').Append('|').Append(term.Value.Length).Append(':')
                    .Append(term.Value);
                break;

            default:
                throw new ArgumentOutOfRangeException(nameof(node), node, "Unknown part of a log query.");
        }
    }

    private static void AppendAll(StringBuilder key, string opening, IEnumerable<LogQueryNode> operands)
    {
        key.Append(opening);

        foreach (var operand in operands)
        {
            Append(key.Append(' '), operand);
        }

        key.Append(')');
    }

    private static bool IsComparison(string? op) =>
        op is LogQueryTerm.Above or LogQueryTerm.AtLeast or LogQueryTerm.Below or LogQueryTerm.AtMost;
}
