namespace Veyra.Query.Overview.Headline.Api;

/// <summary>
/// Whether the verdict can be trusted (ADR 0081): a quiet board means nothing when an agent stopped sending.
/// </summary>
/// <param name="Reporting">How many things are reporting.</param>
/// <param name="Total">How many things are watched.</param>
/// <param name="NewestAt">When the newest data arrived from any thing; null when none has.</param>
/// <param name="AgentsUp">How many Veyra agents are online; null for a person who sees only some blocks.</param>
/// <param name="Agents">How many agents there are; null with <paramref name="AgentsUp"/>.</param>
public sealed record HeadlineTrustResponse(int Reporting, int Total, DateTimeOffset? NewestAt, int? AgentsUp, int? Agents);
