using Veyra.Core.LogQueries;

namespace Veyra.Storage.Logs;

/// <summary>
/// One day of a property's uses by queries (ADR 0063, section 1), as <c>storage.log_property_use</c> keeps it.
/// </summary>
/// <param name="Day">The day, in UTC.</param>
/// <param name="Name">The property.</param>
/// <param name="Kind">The kind of index its uses asked for: a comparison with a number asks for a number.</param>
/// <param name="Queries">The queries that used it, each counted once a minute.</param>
/// <param name="Refusals">Those of them that were refused.</param>
/// <param name="CheckedRecords">The records those queries checked one by one, or would have.</param>
internal sealed record LogPropertyUseRow(
    DateOnly Day,
    string Name,
    LogPropertyKind Kind,
    int Queries,
    int Refusals,
    long CheckedRecords);
