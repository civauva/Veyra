using Veyra.Core.Assistant;
using Veyra.Core.Security;
using Veyra.Core.Things;
using Veyra.Query.Topology;

namespace Veyra.Query.Assistant;

/// <summary>
/// What the Query module knows belongs with a thing (ADR 0070): the things that call it and that it calls in the last
/// hour, as the map draws them.
/// </summary>
/// <param name="topology">Reads the map as the person sees it.</param>
internal sealed class TopologyRelatedThings(TopologyReader topology) : IRelatedThings
{
    /// <inheritdoc />
    public async Task<RelatedThings> ReadAsync(
        ThingId thing,
        CallerAccess access,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(thing);
        ArgumentNullException.ThrowIfNull(access);

        if (thing.Kind is not (ThingKinds.Service or ThingKinds.Database or ThingKinds.Host))
        {
            return RelatedThings.None;
        }

        var model = await topology.ReadAsync(
            null,
            null,
            thing.EnvironmentOrNull,
            null,
            null,
            simple: false,
            cancellationToken);

        return model is null ? RelatedThings.None : new RelatedThings(CallerLinks.Of(model.Map, thing, access), []);
    }
}
