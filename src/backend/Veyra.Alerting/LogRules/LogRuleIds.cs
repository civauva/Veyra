namespace Veyra.Alerting.LogRules;

/// <summary>
/// The rule names of alerts raised by alert rules on log queries (ADR 0060 section 5): <c>log:</c> and the rule's ID,
/// so they sit in <c>alerting.alert</c> beside the built-in rules' alerts and never clash with their names.
/// </summary>
internal static class LogRuleIds
{
    /// <summary>What every log rule's name starts with.</summary>
    public const string Prefix = "log:";

    /// <summary>The rule name of a log rule's alerts.</summary>
    /// <param name="id">The rule's ID.</param>
    /// <returns>Such as <c>log:0193a0c4-…</c>, in lower case.</returns>
    public static string Of(Guid id) => Prefix + id.ToString("D");

    /// <summary>Whether a rule name is a log rule's.</summary>
    /// <param name="rule">The rule name.</param>
    /// <returns>True when it starts with <see cref="Prefix"/>.</returns>
    public static bool IsLogRule(string? rule) => rule?.StartsWith(Prefix, StringComparison.Ordinal) == true;

    /// <summary>Reads the ID out of a log rule's name.</summary>
    /// <param name="rule">The rule name.</param>
    /// <param name="id">The rule's ID, when it is a log rule's name.</param>
    /// <returns>True when it is.</returns>
    public static bool TryParse(string? rule, out Guid id)
    {
        id = Guid.Empty;

        return IsLogRule(rule) && Guid.TryParseExact(rule![Prefix.Length..], "D", out id);
    }
}
