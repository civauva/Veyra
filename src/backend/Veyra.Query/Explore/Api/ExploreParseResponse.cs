using Veyra.Query.Logs;

namespace Veyra.Query.Explore.Api;

/// <summary>Explore's query parsed once for every signal, as <c>GET /api/v1/explore/parse</c> answers it (ADR 0058).</summary>
/// <param name="Terms">The terms in the order written, as the log bar's parse gives them (ADR 0024).</param>
/// <param name="Signals">For each signal, whether it can use the query and why not.</param>
/// <param name="Tree">The tree of <c>AND</c>, <c>OR</c>, and <c>NOT</c> over the terms (ADR 0060).</param>
/// <param name="Plain">Whether every term is ANDed plainly, as traces and metrics need.</param>
public sealed record ExploreParseResponse(
    IReadOnlyList<LogQueryTermResponse> Terms,
    ExploreSignalsResponse Signals,
    LogQueryNodeResponse? Tree = null,
    bool Plain = true);
