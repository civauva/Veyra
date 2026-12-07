namespace Veyra.Query.Logs;

/// <summary>A parsed log query, as <c>GET /api/v1/logs/parse</c> answers it for the bar (ADR 0024, ADR 0060).</summary>
/// <param name="Terms">The terms in the order written.</param>
/// <param name="Tree">
/// The tree of <c>AND</c>, <c>OR</c>, and <c>NOT</c> over the terms; <see langword="null"/> when empty.
/// </param>
/// <param name="Plain">
/// Whether every term is ANDed plainly, with <c>:</c> or <c>level&gt;=</c> and no wildcard, as before ADR 0060: such a
/// query can be shown and edited as chips alone.
/// </param>
public sealed record LogQueryParseResponse(
    IReadOnlyList<LogQueryTermResponse> Terms,
    LogQueryNodeResponse? Tree = null,
    bool Plain = true);
