namespace Veyra.Core.Traces;

/// <summary>
/// Why a trace failed, from its deepest failed span: the cause rather than the requests that passed it on.
/// </summary>
/// <param name="Service">The service of that span.</param>
/// <param name="SpanName">Its name.</param>
/// <param name="Message">Its exception message, or else its status message, or else its name.</param>
/// <param name="PlainName">
/// Its name as a person whose teams hide SQL text sees it (ADR 0047): a database span named after its statement is
/// named by the statement's summary, or the database system's query, instead.
/// </param>
public sealed record TraceFailure(string Service, string SpanName, string Message, string? PlainName = null);
