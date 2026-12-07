namespace Veyra.Alerting.LogRules;

/// <summary>A rule as Veyra last read it, and why it is not counted when its query no longer parses.</summary>
/// <param name="Rule">The rule.</param>
/// <param name="Broken">What is wrong with its query, or null when it parses.</param>
internal sealed record LogRuleState(LogRule Rule, string? Broken)
{
    /// <summary>Whether it is checked: on, and its query parses.</summary>
    public bool Checked => Rule.Enabled && Broken is null;
}
