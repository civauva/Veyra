using System.Globalization;
using System.Text.RegularExpressions;

namespace Veyra.Query.Logs.Lines;

/// <summary>
/// The catalogue of errors Veyra recognises in a log line, with what each means and how to fix it (ADR 0062). An entry
/// reads the exception's type and message and the line's own message, in English and German; each has tests of the
/// real messages it recognises.
/// </summary>
internal static partial class LineDiagnoses
{
    /// <summary>The entry of a SQL Server deadlock victim, whose deadlock Veyra looks for on the servers.</summary>
    public const string DeadlockVictimId = "sqlserver-deadlock-victim";

    /// <summary>The entry of a SQL Server batch aborted as its caller cancelled the request (error 3980).</summary>
    public const string RequestCancelledId = "sqlserver-request-cancelled";

    private static readonly KnownError[] _catalogue =
    [
        new(
            DeadlockVictimId,
            DeadlockVictim(),
            "SQL Server chose this request as a deadlock victim.",
            "{session} and another session each held a lock the other needed. SQL Server ended the cheaper of the two "
            + "and rolled its transaction back, so nothing it wrote was kept.",
            [
                "Retry the transaction when it fails with error 1205; the second attempt usually succeeds.",
                "Take the tables in the same order in every transaction that writes them, and keep transactions short.",
                "Read the deadlock's graph to see the other side and the resources both wanted.",
            ]),
        new(
            "sqlserver-lock-timeout",
            LockTimeout(),
            "The request waited too long for a lock on SQL Server.",
            "Another session held the rows or the table this request needed for longer than its lock timeout allows, "
            + "so SQL Server gave up waiting with error 1222.",
            [
                "Find what blocked it on the server's Blocking area, at the line's time.",
                "Shorten the transaction that holds the lock, or give the query the index it needs so it touches "
                + "fewer rows.",
            ]),
        new(
            "sql-command-timeout",
            CommandTimeout(),
            "The database did not answer within the command timeout.",
            "The statement ran longer than the client was willing to wait, so the client cancelled it. The work done "
            + "so far was rolled back.",
            [
                "Find the statement on the database's Queries area and read its plan.",
                "Make it faster, usually with an index, or raise the command timeout if it is meant to run long.",
            ]),
        // After the command timeout, whose message also says the operation was cancelled.
        new(
            RequestCancelledId,
            BatchAborted(),
            "The caller cancelled the request, so SQL Server stopped its query.",
            "The client went away or gave up before the answer was ready: a browser that sent a newer request, a "
            + "closed tab, or a caller timeout. The application passed the request's cancellation on to the query, "
            + "and SQL Server aborted the batch with error 3980. The database itself is fine; the request failed "
            + "only because nothing handled the cancellation.",
            [
                "Treat a cancelled request as cancelled: when HttpContext.RequestAborted has fired, catch "
                + "OperationCanceledException and SQL error 3980, answer 499, and log nothing.",
                "If people type into a search box, wait until they pause before sending a request, so fewer requests "
                + "are cancelled.",
                "Ignore a hint to add EnableRetryOnFailure: a retry would run the query again for a caller that has "
                + "already gone.",
            ]),
        new(
            "connection-pool-exhausted",
            PoolExhausted(),
            "Every connection in the pool was in use.",
            "The application asked for a database connection and none came free before the timeout: connections are "
            + "held too long, leaked without being closed, or the pool is too small for the load.",
            [
                "Close every connection when its work is done, with using or await using.",
                "Look for slow statements that hold connections, then raise Max Pool Size only if the load needs it.",
            ]),
        new(
            "sqlserver-unreachable",
            Unreachable(),
            "The application could not reach SQL Server.",
            "The connection failed before SQL Server answered: the server or its network was down, the name did not "
            + "resolve, or a firewall closed the port.",
            [
                "Check the server's availability and its uptime check at the line's time.",
                "Check the connection string's server name and port, and the firewall between the two.",
            ]),
        new(
            "postgres-deadlock",
            PostgresDeadlock(),
            "PostgreSQL ended this transaction to break a deadlock.",
            "Two transactions each waited for a lock the other held. PostgreSQL rolled one back with error 40P01 so "
            + "the other could finish.",
            [
                "Retry the transaction when it fails with 40P01.",
                "Lock the rows in the same order in every transaction, for example by their key.",
            ]),
        new(
            "http-client-timeout",
            HttpClientTimeout(),
            "An outgoing HTTP call ran past its timeout.",
            "The service called another over HTTP and gave up waiting, so the call was cancelled. The other side may "
            + "still have done the work.",
            [
                "Open the line's request to see which call was slow and how long it took.",
                "Make the other side faster, or raise the client's timeout if the call is meant to take long.",
            ]),
    ];

    /// <summary>
    /// Finds what a line's error is, from its exception's type and message and its own message.
    /// </summary>
    /// <param name="body">The line's message.</param>
    /// <param name="attributes">
    /// The line's attributes, where <c>exception.type</c> and <c>exception.message</c> are.
    /// </param>
    /// <returns>The diagnosis, or <see langword="null"/> when the error is not in the catalogue.</returns>
    public static LineDiagnosis? Find(string body, IReadOnlyDictionary<string, string> attributes)
    {
        ArgumentNullException.ThrowIfNull(body);
        ArgumentNullException.ThrowIfNull(attributes);

        var text = string.Join(
            '\n',
            attributes.GetValueOrDefault("exception.type"),
            attributes.GetValueOrDefault("exception.message"),
            body);

        foreach (var known in _catalogue)
        {
            var match = known.Pattern.Match(text);

            if (!match.Success)
            {
                continue;
            }

            int? session = match.Groups["session"].Success
                ? int.Parse(match.Groups["session"].Value, CultureInfo.InvariantCulture)
                : null;
            var who = session is { } number ? $"Session {number}" : "This request's session";

            return new LineDiagnosis(
                known.Id,
                known.Headline,
                known.Meaning.Replace("{session}", who, StringComparison.Ordinal),
                known.Fix,
                session);
        }

        return null;
    }

    // Error 1205, as SQL Server writes it in English and in German; the session comes before the words.
    [GeneratedRegex(
        @"(?:\((?:Process ID|Prozess-ID) (?<session>\d+)\)[^\n]*?)?"
        + "(?:chosen as the deadlock victim|als Deadlockopfer ausgewählt)",
        RegexOptions.IgnoreCase)]
    private static partial Regex DeadlockVictim();

    [GeneratedRegex(@"Lock request time out period exceeded", RegexOptions.IgnoreCase)]
    private static partial Regex LockTimeout();

    [GeneratedRegex(@"Execution Timeout Expired", RegexOptions.IgnoreCase)]
    private static partial Regex CommandTimeout();

    // Error 3980, as SQL Server writes it in English and in German.
    [GeneratedRegex(
        @"batch is aborted, this can be caused by abort signal|weil der Batch abgebrochen wurde",
        RegexOptions.IgnoreCase)]
    private static partial Regex BatchAborted();

    [GeneratedRegex(@"obtaining a connection from the pool", RegexOptions.IgnoreCase)]
    private static partial Regex PoolExhausted();

    [GeneratedRegex(@"error occurred while establishing a connection to SQL Server", RegexOptions.IgnoreCase)]
    private static partial Regex Unreachable();

    [GeneratedRegex(@"\b40P01\b|deadlock detected", RegexOptions.IgnoreCase)]
    private static partial Regex PostgresDeadlock();

    [GeneratedRegex(@"HttpClient\.Timeout", RegexOptions.IgnoreCase)]
    private static partial Regex HttpClientTimeout();
}
