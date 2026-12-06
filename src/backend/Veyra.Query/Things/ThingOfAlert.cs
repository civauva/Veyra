using Veyra.Core.Alerts;
using Veyra.Core.Things;
using Veyra.Core.Uptime;

namespace Veyra.Query.Things;

/// <summary>
/// The thing an alert is about (ADR 0058), named as its page and the thing summary name it, so a line about an alert
/// can open the thing rather than a list. Pure.
/// </summary>
internal static class ThingOfAlert
{
    /// <summary>The thing of an alert's block.</summary>
    /// <param name="alert">The alert.</param>
    /// <param name="checks">The uptime checks, which name a check alert's thing by the check's ID.</param>
    /// <returns>
    /// A service with its environment; a host, a database server, or a container without one, as the lists name them,
    /// a container with its host; a check by its ID. Null for a container without its host, and for a check that no
    /// longer exists.
    /// </returns>
    public static ThingId? IdOf(AlertState alert, IReadOnlyList<CheckHealth> checks)
    {
        ArgumentNullException.ThrowIfNull(alert);
        ArgumentNullException.ThrowIfNull(checks);

        var subject = alert.Subject;

        switch (subject.Kind)
        {
            case AlertBlockKind.Service:
                return new ThingId(ThingKinds.Service, alert.Environment ?? "", subject.Name);

            case AlertBlockKind.Host:
                return new ThingId(ThingKinds.Host, "", subject.Name);

            case AlertBlockKind.Database:
                return new ThingId(ThingKinds.Database, "", subject.Name);

            case AlertBlockKind.Container:
                // The container's host stands in its part (ADR 0018), and its page names it host/name. Without its
                // host the container has no page: two hosts may run containers of one name.
                if (subject.Part is { Length: > 0 } host)
                {
                    return new ThingId(ThingKinds.Container, "", $"{host}/{subject.Name}");
                }

                return subject.Name.Contains('/', StringComparison.Ordinal)
                    ? new ThingId(ThingKinds.Container, "", subject.Name)
                    : null;

            default:
                // A check's name is unique within its environment, and its page is addressed by its ID.
                return checks.FirstOrDefault(check =>
                    string.Equals(check.Name, subject.Name, StringComparison.Ordinal)
                    && (alert.Environment is null || check.Environment == alert.Environment)) is { } found
                    ? new ThingId(ThingKinds.Check, found.Environment, found.Id.ToString())
                    : null;
        }
    }

    /// <summary>The kind of thing an alert's block is.</summary>
    /// <param name="kind">The block's kind.</param>
    /// <returns>One of the <see cref="ThingKinds"/>.</returns>
    public static string KindOf(AlertBlockKind kind) => kind switch
    {
        AlertBlockKind.Host => ThingKinds.Host,
        AlertBlockKind.Database => ThingKinds.Database,
        AlertBlockKind.Container => ThingKinds.Container,
        AlertBlockKind.Check => ThingKinds.Check,
        _ => ThingKinds.Service,
    };
}
