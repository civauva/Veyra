namespace Veyra.Core.LogQueries;

/// <summary>Reading a parsed log query's tree.</summary>
public static class LogQueryNodes
{
    /// <summary>Every term under a part of the tree, in the order written.</summary>
    /// <param name="node">The part.</param>
    /// <returns>The terms.</returns>
    public static IEnumerable<LogQueryTerm> Terms(this LogQueryNode node)
    {
        ArgumentNullException.ThrowIfNull(node);

        return node switch
        {
            LogQueryTerm term => [term],
            LogQueryNot not => not.Operand.Terms(),
            LogQueryAnd and => and.Operands.SelectMany(Terms),
            LogQueryOr or => or.Operands.SelectMany(Terms),
            _ => throw new ArgumentOutOfRangeException(nameof(node), node, "Unknown part of a log query."),
        };
    }
}
