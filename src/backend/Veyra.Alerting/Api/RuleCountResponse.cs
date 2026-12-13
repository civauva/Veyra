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
/// <param name="Open">How many of its alerts are open now, so its card stands out (VEY-235).</param>
/// <param name="OpenCritical">How many of those are critical.</param>
/// <param name="OpenWarning">How many of those are warnings.</param>
public sealed record RuleCountResponse(
    string Rule,
    int Count,
    bool Enabled,
    double? AdviceThreshold,
    double? WarningThreshold,
    double? CriticalThreshold,
    int WindowSeconds,
    int Open = 0,
    int OpenCritical = 0,
    int OpenWarning = 0);
