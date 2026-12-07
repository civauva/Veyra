using Veyra.Core.LogQueries;

namespace Veyra.Core.LogRules;

/// <summary>
/// What a log rule matches (ADR 0060 section 5): its query, parsed, and the environment it is kept to.
/// </summary>
/// <param name="Rule">The rule's ID.</param>
/// <param name="Version">
/// The version of its query. A changed query counts under a new version, so the lines counted before the change do
/// not count toward it.
/// </param>
/// <param name="Environment">The only environment whose lines it counts, or null for every environment.</param>
/// <param name="Condition">The query's tree, without a stage.</param>
public sealed record LogRuleMatch(Guid Rule, int Version, string? Environment, LogQueryNode Condition);
