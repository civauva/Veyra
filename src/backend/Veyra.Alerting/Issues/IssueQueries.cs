namespace Veyra.Alerting.Issues;

/// <summary>
/// The log query that finds an issue's errors (ADR 0024, ADR 0036): its service, environment, exception type, and
/// function, so the issue's page lists them and "Show all" opens the Logs screen with the same query.
/// </summary>
internal static class IssueQueries
{
    /// <summary>The query of an issue's errors.</summary>
    /// <param name="issue">The issue.</param>
    /// <returns>
    /// Such as <c>service:shop-api exception.type:System.TimeoutException code.function.name:Pay</c>.
    /// </returns>
    public static string Of(Issue issue)
    {
        ArgumentNullException.ThrowIfNull(issue);

        var terms = new List<string> { Term("service", issue.Service) };

        if (issue.Environment.Length > 0)
        {
            terms.Add(Term("env", issue.Environment));
        }

        terms.Add(Term("exception.type", issue.Type));

        if (issue.Function is { } function)
        {
            terms.Add(Term("code.function.name", function));
        }

        return string.Join(' ', terms);
    }

    /// <summary>
    /// A term as the language writes it: the value as it is when it is one plain word, quoted otherwise.
    /// </summary>
    private static string Term(string field, string value)
    {
        var plain = value.Length > 0
            && !value.Any(character => char.IsWhiteSpace(character) || character is '"' or '(' or ')');

        if (plain)
        {
            return $"{field}:{value}";
        }

        var escaped = value
            .Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("\"", "\\\"", StringComparison.Ordinal);

        return $"{field}:\"{escaped}\"";
    }
}
