using System.Globalization;

namespace Veyra.Core.Alerts;

/// <summary>
/// An incident as other modules read it (ADR 0026): which alerts it groups and when it was open, so the Query module
/// can gather what surrounds it and draw its page in the shape of a thing's (ADR 0058).
/// </summary>
/// <param name="Id">The incident's ID.</param>
/// <param name="Number">Its number, which people say: INC-42.</param>
/// <param name="Environment">The environment of its alerts, or <see langword="null"/> when they name none.</param>
/// <param name="OpenedAt">When its first alert opened.</param>
/// <param name="ResolvedAt">When its last alert resolved; <see langword="null"/> while any is open.</param>
/// <param name="Alerts">Its alerts, in the order they joined, each with its rule and subject.</param>
/// <param name="Title">The headline of its first alert, or of the worst one that joined later; empty when unknown.</param>
/// <param name="AcknowledgedAt">When someone acknowledged it; <see langword="null"/> when nobody has.</param>
/// <param name="AcknowledgedBy">Who acknowledged it, by name; <see langword="null"/> when nobody has.</param>
/// <param name="Headlines">
/// The headline of each alert by its ID, as notifications word it, so a person who sees only some alerts gets a title
/// of their own (<see cref="SeenIncident"/>); <see langword="null"/> when not read.
/// </param>
public sealed record IncidentState(
    Guid Id,
    long Number,
    string? Environment,
    DateTimeOffset OpenedAt,
    DateTimeOffset? ResolvedAt,
    IReadOnlyList<AlertState> Alerts,
    string Title = "",
    DateTimeOffset? AcknowledgedAt = null,
    string? AcknowledgedBy = null,
    IReadOnlyDictionary<Guid, string>? Headlines = null)
{
    /// <summary>
    /// The incident as a person sees it (ADR 0047): only the alerts they see, with the title and times those make.
    /// </summary>
    /// <param name="sees">Whether the person sees an alert's block.</param>
    /// <returns>The incident they see; its alerts are empty when they see none.</returns>
    public IncidentState SeenBy(Func<AlertState, bool> sees)
    {
        ArgumentNullException.ThrowIfNull(sees);

        var seen = Alerts.Where(sees).ToList();
        var worst = Alerts.Count == 0 ? AlertSeverity.Caution : Alerts.Max(alert => alert.Severity);
        var head = SeenIncident.Of(
            new SeenIncident(Title, worst, OpenedAt, ResolvedAt),
            Alerts.Count,
            seen,
            alert => Headlines?.GetValueOrDefault(alert.Id) ?? Key);

        return this with { Alerts = seen, Title = head.Title, OpenedAt = head.OpenedAt, ResolvedAt = head.ResolvedAt };
    }

    /// <summary>The key people see and say, such as <c>INC-42</c>.</summary>
    public string Key => KeyOf(Number);

    /// <summary>
    /// Where it stands: <c>resolved</c> once its last alert resolved, <c>acknowledged</c> while someone is on it, and
    /// <c>open</c> otherwise.
    /// </summary>
    public string State => (ResolvedAt, AcknowledgedAt) switch
    {
        ({ }, _) => "resolved",
        (null, { }) => "acknowledged",
        _ => "open",
    };

    /// <summary>The key of an incident number.</summary>
    /// <param name="number">The number.</param>
    /// <returns>The key, such as <c>INC-42</c>.</returns>
    public static string KeyOf(long number) => string.Create(CultureInfo.InvariantCulture, $"INC-{number}");
}
