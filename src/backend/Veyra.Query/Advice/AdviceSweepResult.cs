namespace Veyra.Query.Advice;

/// <summary>What one run of the advice sweep did (ADR 0067), for the Data flow screen (ADR 0045).</summary>
/// <param name="Servers">How many SQL Servers it read.</param>
/// <param name="Failed">How many of them failed to read.</param>
/// <param name="Findings">How many findings and pieces of tuning advice they had.</param>
internal sealed record AdviceSweepResult(int Servers, int Failed, int Findings);
