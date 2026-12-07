namespace Veyra.Query.Logs.Lines.Api;

/// <summary>
/// What Veyra knows about one opened log line beyond what it carries (ADR 0062): what its error means, and how
/// often lines like it came. A part Veyra could not read is left out.
/// </summary>
/// <param name="Diagnosis">
/// What its error means and how to fix it, or <see langword="null"/> when it is not known.
/// </param>
/// <param name="History">
/// How often lines like it came, or <see langword="null"/> when its message has no fixed part.
/// </param>
public sealed record LineInsightResponse(LineDiagnosisResponse? Diagnosis, LineHistoryResponse? History);
