namespace Veyra.Core.Traces;

/// <summary>
/// What one request called while it ran, added up per target (ADR 0058): the service's own client spans of that
/// trace between the request's start and end.
/// </summary>
/// <param name="SpanId">The request's server span ID, in lower-case hex.</param>
/// <param name="Kind">A database statement, or a call over HTTP.</param>
/// <param name="Target">
/// The statement (its <c>db.query.summary</c>, else its text, else the span name); for a call answered by another
/// service, the name of that service's server span; otherwise the <c>server.address</c> called.
/// </param>
/// <param name="Service">The service that answered the call, when its server span arrived; null otherwise.</param>
/// <param name="Calls">How many calls the request made to the target.</param>
/// <param name="Duration">How long those calls took together.</param>
/// <param name="Summarized">
/// Whether every call to a database target carried <c>db.query.summary</c>, so the target names no statement text.
/// </param>
public sealed record RequestCall(
    string SpanId,
    RouteCallKind Kind,
    string Target,
    string? Service,
    int Calls,
    TimeSpan Duration,
    bool Summarized);
