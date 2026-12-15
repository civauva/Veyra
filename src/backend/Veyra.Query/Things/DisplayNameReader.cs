using Veyra.Core.Things;

namespace Veyra.Query.Things;

/// <summary>
/// Gives the display names to the modules that word things themselves (ADR 0072), such as Alerting's notifications,
/// through <see cref="IThingNames"/>. The table is small, one row a named thing, so it is read whole each time.
/// </summary>
/// <param name="store">The display names.</param>
internal sealed class DisplayNameReader(DisplayNameStore store) : IThingNames
{
    /// <inheritdoc />
    public async Task<ThingNames> ReadAsync(CancellationToken cancellationToken)
    {
        var names = await store.ListAsync(cancellationToken);

        return new ThingNames(names.Select(name => new ThingName(name.Kind, name.Name, name.DisplayName)));
    }
}
