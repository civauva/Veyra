namespace Veyra.Alerting.Issues;

/// <summary>
/// Settings of the built-in rule for new and regressed issues, bound from the <c>Veyra:Alerting:NewIssue</c> section
/// (VEY-98, ADR 0036).
/// </summary>
/// <remarks>
/// The rule raises a caution on a service with an issue first seen in the last day, and a warning when a resolved issue
/// came back. The alert closes when the issue is resolved or ignored, or after the day.
/// </remarks>
public sealed class NewIssueOptions
{
    /// <summary>Whether the rule runs. On by default.</summary>
    public bool Enabled { get; set; } = true;
}
