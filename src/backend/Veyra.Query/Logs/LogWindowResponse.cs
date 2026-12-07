namespace Veyra.Query.Logs;

/// <summary>One window of a rule's preview: the lines its query matched in it.</summary>
/// <param name="Start">The start of the window.</param>
/// <param name="Lines">The lines the query matched in the window.</param>
/// <param name="Passes">Whether the rule's count was passed in it, so the rule would have alerted.</param>
public sealed record LogWindowResponse(DateTimeOffset Start, long Lines, bool Passes);
