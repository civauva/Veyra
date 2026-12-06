using Veyra.Core.Security;
using Veyra.Core.Things;

namespace Veyra.Query.Things;

/// <summary>
/// The area of access (ADR 0047) each kind of thing is read under: the area whose list of the kind exists already, so
/// a thing is seen exactly when its list is.
/// </summary>
internal static class ThingAccess
{
    /// <summary>The area of a kind.</summary>
    /// <param name="kind">One of the <see cref="ThingKinds"/>.</param>
    /// <returns>
    /// Metrics for services, hosts, and containers (the Resources lists); Databases for database servers; Jobs for
    /// jobs; Uptime for checks.
    /// </returns>
    /// <exception cref="ArgumentException">The kind is not one of the <see cref="ThingKinds"/>.</exception>
    public static AccessArea AreaOf(string kind) => kind switch
    {
        ThingKinds.Service or ThingKinds.Host or ThingKinds.Container => AccessArea.Metrics,
        ThingKinds.Database => AccessArea.Databases,
        ThingKinds.Job => AccessArea.Jobs,
        ThingKinds.Check => AccessArea.Uptime,
        _ => throw new ArgumentException($"'{kind}' is not a kind of thing.", nameof(kind)),
    };

    /// <summary>Whether a person may read things of a kind.</summary>
    /// <param name="access">The person's access.</param>
    /// <param name="kind">One of the <see cref="ThingKinds"/>.</param>
    /// <returns>Whether they may view its area.</returns>
    public static bool Reads(CallerAccess access, string kind)
    {
        ArgumentNullException.ThrowIfNull(access);

        return access.May(AreaOf(kind), AreaLevel.View);
    }
}
