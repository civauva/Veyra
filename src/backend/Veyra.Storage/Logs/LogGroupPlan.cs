using Veyra.Core.LogQueries;

namespace Veyra.Storage.Logs;

/// <summary>Where a grouping is read (ADR 0060, section 8).</summary>
/// <param name="Source">The counts, the lines, or <see langword="null"/> when neither may answer it.</param>
/// <param name="Kind">Which counts, when read from them.</param>
internal sealed record LogGroupPlan(LogGroupSource? Source, LogGroupCountKind Kind);
