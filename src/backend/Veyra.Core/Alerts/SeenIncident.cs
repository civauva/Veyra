namespace Veyra.Core.Alerts;

/// <summary>
/// What a person sees of an incident's head when their teams hide some of its alerts (ADR 0047): its title, worst
/// severity, and times come from the alerts they see, so nothing names or dates a block they may not see.
/// </summary>
/// <remarks>
/// An incident's own title is the headline of its first alert, or of a worse one that joined later (ADR 0026). For a
/// person who sees only some alerts, the title is the headline of the worst alert they see, the first to open among
/// equals. The incident opened when the first of those opened, and it is over for them once all of those resolved.
/// </remarks>
/// <param name="Title">The title the person sees.</param>
/// <param name="Severity">The worst severity of the alerts they see.</param>
/// <param name="OpenedAt">When the first alert they see opened.</param>
/// <param name="ResolvedAt">When the last alert they see resolved; <see langword="null"/> while any is open.</param>
public sealed record SeenIncident(
    string Title,
    AlertSeverity Severity,
    DateTimeOffset OpenedAt,
    DateTimeOffset? ResolvedAt)
{
    /// <summary>What a person sees of an incident's head. Pure.</summary>
    /// <param name="whole">The incident's own head, as every alert of it makes it.</param>
    /// <param name="total">How many alerts the incident has.</param>
    /// <param name="seen">The alerts the person sees.</param>
    /// <param name="headline">The headline of an alert, as notifications word it.</param>
    /// <returns>The head unchanged when the person sees every alert, or none; otherwise one made of what they see.</returns>
    public static SeenIncident Of(
        SeenIncident whole,
        int total,
        IReadOnlyList<AlertState> seen,
        Func<AlertState, string> headline)
    {
        ArgumentNullException.ThrowIfNull(whole);
        ArgumentNullException.ThrowIfNull(seen);
        ArgumentNullException.ThrowIfNull(headline);

        if (seen.Count == 0 || seen.Count >= total)
        {
            return whole;
        }

        var leading = seen
            .OrderByDescending(alert => alert.Severity)
            .ThenBy(alert => alert.OpenedAt)
            .First();

        return new SeenIncident(
            headline(leading),
            seen.Max(alert => alert.Severity),
            seen.Min(alert => alert.OpenedAt),
            seen.All(alert => alert.ResolvedAt is not null) ? seen.Max(alert => alert.ResolvedAt) : null);
    }
}
