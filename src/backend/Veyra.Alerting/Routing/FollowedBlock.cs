using Veyra.Core.Alerts;

namespace Veyra.Alerting.Routing;

/// <summary>
/// A thing a person follows (ADR 0065): a service, host, database server, container, or uptime check, named as its
/// page names it. A disk's alert is its host's, as its subject is the host.
/// </summary>
/// <param name="Kind">The kind of block.</param>
/// <param name="Environment">Its environment; empty when its telemetry names none, as alerts keep it null.</param>
/// <param name="Name">
/// Its name: for a database server its engine and server, for a container its host and name as <c>host/name</c>, and
/// for an uptime check its ID.
/// </param>
public sealed record FollowedBlock(AlertBlockKind Kind, string Environment, string Name)
{
    /// <summary>The block an alert is about, named as its page names it.</summary>
    /// <param name="alert">The alert.</param>
    /// <returns>Its block.</returns>
    public static FollowedBlock Of(AlertState alert)
    {
        ArgumentNullException.ThrowIfNull(alert);

        // A container's page names it with its host; its alerts keep the host as their part.
        var name = alert.Subject.Kind == AlertBlockKind.Container && alert.Subject.Part is { Length: > 0 } host
            ? $"{host}/{alert.Subject.Name}"
            : alert.Subject.Name;

        return new FollowedBlock(alert.Subject.Kind, alert.Environment ?? string.Empty, name);
    }

    /// <summary>Whether a person who follows these blocks follows the block an alert is about.</summary>
    /// <param name="follows">What they follow.</param>
    /// <param name="alert">The alert.</param>
    /// <returns>
    /// Whether they do. A container followed by its name alone, as it was pinned before containers had pages, counts
    /// for that name on any host.
    /// </returns>
    public static bool IsFollowed(IReadOnlySet<FollowedBlock> follows, AlertState alert)
    {
        ArgumentNullException.ThrowIfNull(follows);
        ArgumentNullException.ThrowIfNull(alert);

        return follows.Contains(Of(alert))
            || (alert.Subject.Kind == AlertBlockKind.Container
                && follows.Contains(new FollowedBlock(
                    AlertBlockKind.Container,
                    alert.Environment ?? string.Empty,
                    alert.Subject.Name)));
    }
}
