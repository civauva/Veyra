namespace Veyra.Core.Traces;

/// <summary>
/// One thing a route's requests called, among the traces read (VEY-99, ADR 0035): a database statement or an outgoing
/// host, with how often and how long. Figures of sampled traces, not of every request.
/// </summary>
/// <param name="Route">
/// The route of the requests, from the service's server span's <c>http.route</c>; <c>(none)</c> without one.
/// </param>
/// <param name="Method">Their HTTP method, or <see langword="null"/>.</param>
/// <param name="Kind">A database statement or an outgoing host.</param>
/// <param name="Target">
/// The statement (<c>db.query.summary</c>, else <c>db.query.text</c> or <c>db.statement</c>, else the span's name) or
/// the host (<c>server.address</c>).
/// </param>
/// <param name="RouteRequests">How many of the route's requests were read.</param>
/// <param name="Requests">How many of them made the call.</param>
/// <param name="Calls">How many times it was called, in all.</param>
/// <param name="MostPerRequest">The most times one request called it; ten or more is an N+1.</param>
/// <param name="Total">How long the calls took together.</param>
/// <param name="P95">The 95th percentile of one call's duration, by nearest rank.</param>
/// <param name="Summarized">
/// Whether a statement was named by its <c>db.query.summary</c> in every call, so it holds no statement text and stays
/// when a person's teams hide SQL text (ADR 0047).
/// </param>
public sealed record RouteCall(
    string Route,
    string? Method,
    RouteCallKind Kind,
    string Target,
    int RouteRequests,
    int Requests,
    int Calls,
    int MostPerRequest,
    TimeSpan Total,
    TimeSpan P95,
    bool Summarized = false);
