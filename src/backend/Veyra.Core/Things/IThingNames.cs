namespace Veyra.Core.Things;

/// <summary>
/// Reads the display names of things (ADR 0072). Query keeps them; a module that names things in its own words, such
/// as Alerting's notifications and incident titles, reads them through this, so it need not reference Query.
/// </summary>
public interface IThingNames
{
    /// <summary>Reads every display name as it is now.</summary>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The names.</returns>
    Task<ThingNames> ReadAsync(CancellationToken cancellationToken);
}
