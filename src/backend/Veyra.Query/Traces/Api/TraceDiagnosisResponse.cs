namespace Veyra.Query.Traces.Api;

/// <summary>
/// What a failed trace's error means and how to fix it (VEY-217): the known error (ADR 0062) one of its failed spans
/// carries in an exception or its status message.
/// </summary>
/// <param name="Id">The catalogue entry, such as <c>sqlserver-request-cancelled</c>.</param>
/// <param name="Headline">What happened, in one sentence.</param>
/// <param name="Meaning">Why it happened.</param>
/// <param name="Fix">The steps that fix it, in order.</param>
/// <param name="SpanId">The failed span that carries the error.</param>
public sealed record TraceDiagnosisResponse(
    string Id,
    string Headline,
    string Meaning,
    IReadOnlyList<string> Fix,
    string SpanId);
