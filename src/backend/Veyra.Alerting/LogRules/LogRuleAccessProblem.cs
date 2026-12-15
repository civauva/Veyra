namespace Veyra.Alerting.LogRules;

/// <summary>Why a person may not save an alert rule on a log query as it is (VEY-245).</summary>
/// <param name="Field">The rule's field the editor shows it at, as <c>environment</c> or <c>query</c>.</param>
/// <param name="Message">What to change.</param>
internal sealed record LogRuleAccessProblem(string Field, string Message);
