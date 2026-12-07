namespace Veyra.Alerting.Api;

/// <summary>The lines a log rule matched up to one point of its alert's chart.</summary>
/// <param name="At">The end of the bucket.</param>
/// <param name="Lines">The lines it matched in the bucket.</param>
/// <param name="WindowLines">The lines it matched in its window ending here: what it compared with its count.</param>
public sealed record LogRulePointResponse(DateTimeOffset At, long Lines, long WindowLines);
