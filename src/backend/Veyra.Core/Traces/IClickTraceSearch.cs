namespace Veyra.Core.Traces;

/// <summary>
/// Reads a browser app's newest click traces (ADR 0086), so the time of each action can be split by layer when it is
/// read: traces whose root span a browser sent, with every span stored for them.
/// </summary>
public interface IClickTraceSearch
{
    /// <summary>
    /// Reads the newest traces of the window whose root span a browser of the query's one service sent, and every span
    /// of them that started within half an hour of the window, since the server's clock may differ from the browser's.
    /// </summary>
    /// <param name="query">The window, exactly one service, its environments, and the blocks the person sees.</param>
    /// <param name="maxTraces">The most traces read, newest first.</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The spans, grouped by nothing; a trace's spans share its trace ID.</returns>
    Task<IReadOnlyList<Span>> ClickTracesAsync(TraceQuery query, int maxTraces, CancellationToken cancellationToken);
}
