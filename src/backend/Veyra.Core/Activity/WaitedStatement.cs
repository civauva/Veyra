namespace Veyra.Core.Activity;

/// <summary>
/// A statement the live view saw waiting in a period (ADR 0020, area 3), added up over the reads every 30 seconds. SQL
/// Server gives some work no query hash, such as BACKUP, RESTORE, and DBCC; such work is listed by its command, so the
/// waits it caused on the heat map have a row (VEY-244).
/// </summary>
/// <param name="QueryHash">The statement's query hash; empty for a command SQL Server gives none.</param>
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
/// <param name="Command">
/// The command, such as <c>BACKUP DATABASE</c>, when the work has no query hash; empty for a statement.
/// </param>
/// <param name="Program">The program that ran it most often, such as SQL Server Agent's job step.</param>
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
    WaitBlocker? BlockedBy,
    string Command = "",
    string Program = "")
{
    /// <summary>The prefix of the key of work listed by its command, which no query hash can start with.</summary>
    public const string CommandKey = "command:";

    /// <summary>
    /// The key a waiting read is added up under: its query hash, or its command when SQL Server gave it no query hash.
    /// </summary>
    /// <param name="queryHash">The read's query hash, empty when it has none.</param>
    /// <param name="command">The read's command.</param>
    /// <returns>The key.</returns>
    public static string KeyOf(string queryHash, string command)
    {
        ArgumentNullException.ThrowIfNull(queryHash);
        ArgumentNullException.ThrowIfNull(command);

        return queryHash.Length > 0 ? queryHash : CommandKey + command;
    }

    /// <summary>The key this statement or command is added up under.</summary>
    public string Key => KeyOf(QueryHash, Command);
}
