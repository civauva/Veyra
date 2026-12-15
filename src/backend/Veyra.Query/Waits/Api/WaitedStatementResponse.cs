using Veyra.Query.Queries.Api;

namespace Veyra.Query.Waits.Api;

/// <summary>A statement that waited in the pick, with its blocker, plans, and the advisor's advice.</summary>
/// <param name="QueryHash">
/// The statement's query hash, which opens its page; empty for a command SQL Server gives none, such as a backup.
/// </param>
/// <param name="Database">The database it ran in.</param>
/// <param name="Name">The name Veyra gives it, such as <c>Select of Invoices by CustomerId</c>.</param>
/// <param name="Text">Its text; masked when the person's teams hide SQL text (ADR 0047).</param>
/// <param name="WaitedSeconds">
/// The time it waited, estimated from the reads: each read counts the wait it saw, up to the 30 seconds between reads.
/// </param>
/// <param name="Samples">In how many session reads it was waiting.</param>
/// <param name="Sessions">How many sessions ran it while waiting.</param>
/// <param name="Runs">How many times it ran in the pick, from the agent's statement figures; null when unknown.</param>
/// <param name="AverageWaitMs">The time waited per run; null without runs.</param>
/// <param name="LongestWaitMs">The longest single wait a read saw.</param>
/// <param name="WaitTypes">The wait types it waited on.</param>
/// <param name="Plans">The plans it ran with while waiting, which open as <c>plans/{planHash}</c>.</param>
/// <param name="BlockedBy">The session it waited for most often; null when no read saw it blocked.</param>
/// <param name="Findings">The findings of its newest plan, as the Queries tab lists them.</param>
/// <param name="Advice">The tuning advisor's advice (ADR 0044), the worst first.</param>
/// <param name="Command">
/// The command, such as <c>BACKUP DATABASE</c>, when SQL Server gives the work no query hash; empty for a statement
/// (VEY-244).
/// </param>
/// <param name="Program">The program that ran it most often, such as SQL Server Agent's job step.</param>
public sealed record WaitedStatementResponse(
    string QueryHash,
    string Database,
    string Name,
    string Text,
    double WaitedSeconds,
    int Samples,
    int Sessions,
    long? Runs,
    double? AverageWaitMs,
    double LongestWaitMs,
    IReadOnlyList<string> WaitTypes,
    IReadOnlyList<string> Plans,
    WaitBlockerResponse? BlockedBy,
    IReadOnlyList<PlanWarningResponse> Findings,
    IReadOnlyList<AdviceResponse> Advice,
    string Command,
    string Program);
