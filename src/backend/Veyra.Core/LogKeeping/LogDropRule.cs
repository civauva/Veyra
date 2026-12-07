namespace Veyra.Core.LogKeeping;

/// <summary>
/// A rule that drops the log lines its query matches as they arrive, before the bounded queue (ADR 0060 section 7),
/// such as <c>level:debug AND service:chatty</c>. Every dropped line is counted in the data flow (ADR 0045).
/// </summary>
/// <param name="Id">The rule's ID, which the data flow counts its lines by.</param>
/// <param name="Query">The query, in the log query language.</param>
/// <param name="Enabled">Whether it drops lines; a rule switched off is kept with its query.</param>
public sealed record LogDropRule(Guid Id, string Query, bool Enabled);
