namespace Veyra.Alerting.Api;

/// <summary>One built-in rule as the installation sets it, and how many alerts it raised in a period.</summary>
/// <param name="Rule">The rule's name.</param>
/// <param name="Count">The alerts.</param>
/// <param name="Enabled">Whether the rule runs.</param>
/// <param name="AdviceThreshold">
/// Where it raises advice, in its unit; <see langword="null"/> when it raises none (ADR 0061).
/// </param>
/// <param name="WarningThreshold">Where it raises a warning, in its unit; <see langword="null"/> for none.</param>
/// <param name="CriticalThreshold">
/// Where it raises a critical alert, in its unit; <see langword="null"/> for none.
/// </param>
/// <param name="WindowSeconds">The window it measures over.</param>
public sealed record RuleCountResponse(
    string Rule,
    int Count,
    bool Enabled,
    double? AdviceThreshold,
    double? WarningThreshold,
    double? CriticalThreshold,
    int WindowSeconds);
