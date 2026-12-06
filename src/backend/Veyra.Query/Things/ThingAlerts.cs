using Veyra.Core.Alerts;
using Veyra.Core.Security;
using Veyra.Core.Things;

namespace Veyra.Query.Things;

/// <summary>
/// Which open alerts belong to a thing (ADR 0058): those of its block, matched as the resource lists light their rows
/// (<see cref="Resources.ResourceHealth"/>), and only those the person sees (ADR 0047). A job's are its block's
/// alerts of the job rules that name it (ADR 0059). Pure; tested without a database.
/// </summary>
internal static class ThingAlerts
{
    /// <summary>The thing's open alerts.</summary>
    /// <param name="target">The thing, resolved to its block.</param>
    /// <param name="alerts">The alerts; resolved ones are left out.</param>
    /// <param name="scope">What the person sees.</param>
    /// <returns>The thing's open alerts, in the order given.</returns>
    public static IReadOnlyList<AlertState> Of(ThingTarget target, IEnumerable<AlertState> alerts, ReadScope scope)
    {
        ArgumentNullException.ThrowIfNull(target);
        ArgumentNullException.ThrowIfNull(alerts);
        ArgumentNullException.ThrowIfNull(scope);

        return
        [
            .. alerts
                .Where(alert => alert.ResolvedAt is null)
                .Where(alert => alert.Subject.Kind == target.Kind
                    && string.Equals(alert.Subject.Name, target.Name, StringComparison.Ordinal))
                .Where(alert => target.Part is null
                    || string.Equals(alert.Subject.Part, target.Part, StringComparison.Ordinal))
                .Where(alert => target.Id.Kind != ThingKinds.Job || ThingAreas.IsJobRule(alert.Rule))
                .Where(alert => !target.ByEnvironment
                    || target.Environment is null
                    || alert.Environment is null
                    || alert.Environment == target.Environment)
                .Where(alert => scope.SeesBlock(alert.Subject.Kind, alert.Environment, alert.Subject.Name)),
        ];
    }
}
