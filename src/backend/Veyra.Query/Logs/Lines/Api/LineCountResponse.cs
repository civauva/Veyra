namespace Veyra.Query.Logs.Lines.Api;

/// <summary>How many lines came in one hour or day.</summary>
/// <param name="At">The start of the hour or day.</param>
/// <param name="Count">How many came.</param>
public sealed record LineCountResponse(DateTimeOffset At, long Count);
