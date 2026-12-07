namespace Veyra.Query.Advice;

/// <summary>Reads one SQL Server's findings and tuning advice for the advice sweep (ADR 0067).</summary>
internal interface IServerAdviceReader
{
    /// <summary>Reads the server as its pages read it now.</summary>
    /// <param name="engine">The engine, such as <c>microsoft.sql_server</c>.</param>
    /// <param name="server">The server.</param>
    /// <param name="cancellationToken">Cancels the reads.</param>
    /// <returns>What it found; empty lists for an area the server sent nothing for.</returns>
    Task<ServerAdvice> ReadAsync(string engine, string server, CancellationToken cancellationToken);
}
