namespace Veyra.Core.Activity;

/// <summary>
/// A statement the live view saw waiting in a period (ADR 0020, area 3), added up over the reads every 30 seconds.
/// </summary>
/// <param name="QueryHash">The statement's query hash.</param>
/// <param name="Database">The database it ran in.</param>
/// <param name="Text">Its text, up to 4,000 characters.</param>
/// <param name="Samples">In how many session reads it was waiting.</param>
/// <param name="Sessions">How many sessions ran it while waiting.</param>
/// <param name="Waited">
/// The time it waited, estimated from the reads: each read counts the wait it saw, up to the time between reads.
/// </param>
/// <param name="LongestWait">The longest single wait a read saw.</param>
/// <param name="PlanHashes">The plans it ran with while waiting.</param>
/// <param name="WaitTypes">The wait types it waited on, such as <c>LCK_M_U</c>.</param>
/// <param name="BlockedBy">The session it waited for most often; null when no read saw it blocked.</param>
public sealed record WaitedStatement(
    string QueryHash,
    string Database,
    string Text,
    int Samples,
    int Sessions,
    TimeSpan Waited,
    TimeSpan LongestWait,
    IReadOnlyList<string> PlanHashes,
    IReadOnlyList<string> WaitTypes,
    WaitBlocker? BlockedBy);
