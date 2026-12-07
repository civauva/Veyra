using Veyra.Core.Alerts;

namespace Veyra.Core.Advice;

/// <summary>
/// One finding a read of a block found (ADR 0067): what it is, why it matters, how to fix it, and where it shows.
/// </summary>
/// <param name="Key">
/// What makes it the same finding from one read to the next within its block and source, such as
/// <c>storage|log-backup-age|ShopDb</c>; at most <see cref="MaxKey"/> characters. A finding whose key changes starts
/// again, so a key holds no figure that moves.
/// </param>
/// <param name="Part">
/// The database, or another part of the block it is about; <see langword="null"/> for the whole.
/// </param>
/// <param name="Title">One line.</param>
/// <param name="Why">Why it matters.</param>
/// <param name="Fix">What to do, in words.</param>
/// <param name="Script">A statement for a person to review and run, or <see langword="null"/>.</param>
/// <param name="Severity">
/// <see cref="AlertSeverity.Warning"/> for what needs care, <see cref="AlertSeverity.Advice"/> for a recommendation. A
/// finding is never critical: what needs someone now is an alert.
/// </param>
/// <param name="Impact">
/// A share from 0 to 1 of what fixing it can save, or <see langword="null"/> without an honest one.
/// </param>
/// <param name="Link">The app path that shows it, without a time range, such as <c>/databases/e/s/storage</c>.</param>
public sealed record FoundFinding(
    string Key,
    string? Part,
    string Title,
    string Why,
    string Fix,
    string? Script,
    AlertSeverity Severity,
    double? Impact,
    string Link)
{
    /// <summary>The longest key kept, so the table's key stays small enough to index.</summary>
    public const int MaxKey = 400;
}
