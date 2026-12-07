namespace Veyra.Core.LogKeeping;

/// <summary>
/// A rule that keeps the log lines its query matches longer than the normal retention (ADR 0060 section 7), such as
/// <c>level&gt;=error</c> for 90 days. Rules apply in order: a line keeps the days of the first rule it matches.
/// </summary>
/// <param name="Id">The rule's ID.</param>
/// <param name="Query">The query, in the log query language.</param>
/// <param name="Days">How many days a matching line is kept, counted from its day, from 15 to 400.</param>
public sealed record LogKeepRule(Guid Id, string Query, int Days);
