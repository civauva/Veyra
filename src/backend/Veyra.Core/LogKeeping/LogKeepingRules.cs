using Veyra.Core.LogQueries;

namespace Veyra.Core.LogKeeping;

/// <summary>What makes a keep or drop rule valid (ADR 0060 section 7), checked before either is saved.</summary>
public static class LogKeepingRules
{
    /// <summary>The most drop rules: each is tested against every line that arrives.</summary>
    public const int MostDropRules = 50;

    /// <summary>The most keep rules: each is tested against every line of a day before it is dropped.</summary>
    public const int MostKeepRules = 20;

    /// <summary>The fewest days a keep rule keeps lines: fewer would be the normal retention, 14 days by default.</summary>
    public const int FewestKeepDays = 15;

    /// <summary>The most days a keep rule keeps lines: a little over a year, for a yearly comparison.</summary>
    public const int MostKeepDays = 400;

    /// <summary>The longest query a rule takes.</summary>
    public const int LongestQuery = 1_000;

    /// <summary>Why a list of drop rules cannot be saved, or null when it can.</summary>
    /// <param name="rules">The rules, in order.</param>
    /// <returns>The problem, ready to show, naming the rule by its place.</returns>
    public static string? DropProblem(IReadOnlyList<LogDropRule> rules)
    {
        ArgumentNullException.ThrowIfNull(rules);

        if (rules.Count > MostDropRules)
        {
            return $"At most {MostDropRules} drop rules: each is tested against every line that arrives.";
        }

        return Problems(rules.Select(rule => (rule.Id, rule.Query)), "drop");
    }

    /// <summary>Why a list of keep rules cannot be saved, or null when it can.</summary>
    /// <param name="rules">The rules, in order.</param>
    /// <returns>The problem, ready to show, naming the rule by its place.</returns>
    public static string? KeepProblem(IReadOnlyList<LogKeepRule> rules)
    {
        ArgumentNullException.ThrowIfNull(rules);

        if (rules.Count > MostKeepRules)
        {
            return $"At most {MostKeepRules} keep rules: each is tested against every line of a day before it goes.";
        }

        for (var index = 0; index < rules.Count; index++)
        {
            if (rules[index].Days is < FewestKeepDays or > MostKeepDays)
            {
                return $"Keep rule {index + 1} keeps lines for {rules[index].Days} days; "
                    + $"a rule keeps them from {FewestKeepDays} to {MostKeepDays} days.";
            }
        }

        return Problems(rules.Select(rule => (rule.Id, rule.Query)), "keep");
    }

    /// <summary>
    /// Parses a rule's query into the tree that drop rules compile and keep rules write as SQL.
    /// </summary>
    /// <param name="query">The query; it was checked when the rule was saved.</param>
    /// <returns>The tree, or null when the query no longer parses, as after a change of the grammar.</returns>
    public static LogQueryNode? Condition(string query) => LogQueryParser.Parse(query).Root;

    private static string? Problems(IEnumerable<(Guid Id, string Query)> rules, string kind)
    {
        var seen = new HashSet<Guid>();
        var place = 0;

        foreach (var (id, query) in rules)
        {
            place++;

            if (!seen.Add(id))
            {
                return $"The {kind} rules hold rule {place} twice.";
            }

            if (string.IsNullOrWhiteSpace(query))
            {
                return $"{Capitalised(kind)} rule {place} has no query; it would match every line.";
            }

            if (query.Length > LongestQuery)
            {
                return $"{Capitalised(kind)} rule {place} is longer than {LongestQuery} characters.";
            }

            var parse = LogQueryParser.Parse(query);

            if (parse.Error is { } error)
            {
                return $"{Capitalised(kind)} rule {place} does not parse at {error.Position}: {error.Message}";
            }

            if (parse.Root is null)
            {
                return $"{Capitalised(kind)} rule {place} has no terms; it would match every line.";
            }
        }

        return null;
    }

    private static string Capitalised(string word) => char.ToUpperInvariant(word[0]) + word[1..];
}
