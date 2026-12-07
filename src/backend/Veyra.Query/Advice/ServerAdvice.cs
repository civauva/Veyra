using Veyra.Core.Advice;

namespace Veyra.Query.Advice;

/// <summary>What one read of a SQL Server found for the Advice list (ADR 0067), per source.</summary>
/// <param name="Findings">Its server, configuration, storage, and index findings.</param>
/// <param name="Tuning">Its tuning advice.</param>
internal sealed record ServerAdvice(IReadOnlyList<FoundFinding> Findings, IReadOnlyList<FoundFinding> Tuning);
