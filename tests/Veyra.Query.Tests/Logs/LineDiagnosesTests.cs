using Veyra.Query.Logs.Lines;

namespace Veyra.Query.Tests.Logs;

/// <summary>The catalogue of known errors recognises real messages, in English and German (ADR 0062).</summary>
public class LineDiagnosesTests
{
    private static readonly Dictionary<string, string> _none = [];

    [Theory]
    [InlineData(
        "Controlling board data failed (Uid: 6804be4d-91bd-449e-9075-66430fe5db2a). Error: ControllingBoardImportJobStep "
        + "FAILED: SqlException: Die Transaktion (Prozess-ID 55) befand sich auf Sperre Ressourcen aufgrund eines "
        + "anderen Prozesses in einer Deadlocksituation und wurde als Deadlockopfer ausgewählt. Führen Sie die "
        + "Transaktion erneut aus.",
        55)]
    [InlineData(
        "Transaction (Process ID 61) was deadlocked on lock resources with another process and has been chosen as the "
        + "deadlock victim. Rerun the transaction.",
        61)]
    public void Find_SqlServerDeadlockVictim_NamesItsSession(string body, int session)
    {
        var found = LineDiagnoses.Find(body, _none);

        Assert.NotNull(found);
        Assert.Equal("sqlserver-deadlock-victim", found.Id);
        Assert.Equal(session, found.Session);
        Assert.Contains($"Session {session}", found.Meaning, StringComparison.Ordinal);
        Assert.NotEmpty(found.Fix);
    }

    [Theory]
    [InlineData("Lock request time out period exceeded.", "sqlserver-lock-timeout")]
    [InlineData(
        "Microsoft.Data.SqlClient.SqlException (0x80131904): Execution Timeout Expired.  The timeout period elapsed "
        + "prior to completion of the operation or the server is not responding.",
        "sql-command-timeout")]
    [InlineData(
        "Timeout expired.  The timeout period elapsed prior to obtaining a connection from the pool.  This may have "
        + "occurred because all pooled connections were in use and max pool size was reached.",
        "connection-pool-exhausted")]
    [InlineData(
        "A network-related or instance-specific error occurred while establishing a connection to SQL Server.",
        "sqlserver-unreachable")]
    [InlineData("Npgsql.PostgresException (0x80004005): 40P01: deadlock detected", "postgres-deadlock")]
    [InlineData(
        "The request was canceled due to the configured HttpClient.Timeout of 100 seconds elapsing.",
        "http-client-timeout")]
    public void Find_KnownError_IsRecognised(string body, string id)
    {
        var found = LineDiagnoses.Find(body, _none);

        Assert.NotNull(found);
        Assert.Equal(id, found.Id);
        Assert.Null(found.Session);
        Assert.False(string.IsNullOrWhiteSpace(found.Headline));
        Assert.False(string.IsNullOrWhiteSpace(found.Meaning));
        Assert.NotEmpty(found.Fix);
    }

    [Fact]
    public void Find_ExceptionInItsAttributes_IsRecognisedThere()
    {
        var attributes = new Dictionary<string, string>
        {
            ["exception.type"] = "Microsoft.Data.SqlClient.SqlException",
            ["exception.message"] = "Lock request time out period exceeded.",
        };

        Assert.Equal("sqlserver-lock-timeout", LineDiagnoses.Find("Saving the order failed", attributes)?.Id);
    }

    [Theory]
    [InlineData(
        "Fehler beim Ausführen der Anforderung, weil der Batch abgebrochen wurde. Möglicherweise wurde ein "
        + "Abbruchsignal vom Client gesendet, oder eine andere Anforderung wird in derselben Sitzung ausgeführt, "
        + "sodass die Sitzung ausgelastet ist.\r\nDer Vorgang wurde vom Benutzer abgebrochen.")]
    [InlineData(
        "The request failed to run because the batch is aborted, this can be caused by abort signal sent from "
        + "client, or another request is running in the same session, which makes the session busy.\r\nOperation "
        + "cancelled by user.")]
    public void Find_BatchAbortedByTheClient_SaysTheCallerCancelled(string message)
    {
        var attributes = new Dictionary<string, string>
        {
            ["exception.type"] = "Microsoft.Data.SqlClient.SqlException",
            ["exception.message"] = message,
        };

        var found = LineDiagnoses.Find("Search failed", attributes);

        Assert.NotNull(found);
        Assert.Equal(LineDiagnoses.RequestCancelledId, found.Id);
        Assert.Contains("cancel", found.Headline, StringComparison.OrdinalIgnoreCase);
        Assert.Contains(found.Fix, step => step.Contains("RequestAborted", StringComparison.Ordinal));
    }

    [Fact]
    public void Find_TimeoutThatAlsoSaysCancelled_IsTheTimeout()
    {
        var found = LineDiagnoses.Find(
            "Execution Timeout Expired.  The timeout period elapsed prior to completion of the operation or the server "
            + "is not responding.\r\nOperation cancelled by user.",
            _none);

        Assert.Equal("sql-command-timeout", found?.Id);
    }

    [Fact]
    public void Find_UnknownMessage_IsNull()
    {
        Assert.Null(LineDiagnoses.Find("Card declined by the provider", _none));
    }

    [Fact]
    public void Find_DeadlockVictimWithoutItsSession_SaysAnotherSession()
    {
        var found = LineDiagnoses.Find("The transaction was chosen as the deadlock victim.", _none);

        Assert.NotNull(found);
        Assert.Null(found.Session);
        Assert.StartsWith("This request's session", found.Meaning, StringComparison.Ordinal);
    }
}
