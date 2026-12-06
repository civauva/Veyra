using Veyra.Core.Metrics;

namespace Veyra.Query.Queries;

/// <summary>
/// A server's statement series over a window with each one's total, read once and shared by the reads that need the
/// statements' runs and their advice, so the statements that waited cost one read of the totals.
/// </summary>
/// <param name="Series">The statement series.</param>
/// <param name="Totals">Each series' total over the window, by series ID.</param>
internal sealed record StatementSeriesTotals(IReadOnlyList<MetricSeries> Series, IReadOnlyDictionary<long, double> Totals);
