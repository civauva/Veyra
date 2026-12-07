namespace Veyra.Core.LogRules;

/// <summary>One rule to add up: the version of its query, and how far back it looks.</summary>
/// <param name="Rule">The rule's ID.</param>
/// <param name="Version">The version whose counts count; older versions' lines are left out.</param>
/// <param name="Window">How far back from now, from 1 to 60 minutes.</param>
public sealed record LogRuleWindow(Guid Rule, int Version, TimeSpan Window);
