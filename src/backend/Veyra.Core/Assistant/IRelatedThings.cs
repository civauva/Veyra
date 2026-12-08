using Veyra.Core.Security;
using Veyra.Core.Things;

namespace Veyra.Core.Assistant;

/// <summary>
/// What one module knows belongs with a thing, for the Assistant's Related and What to do (ADR 0070): links with why,
/// and the fix steps of the thing's open alerts. The Query module merges every module's answer, so no module
/// references another.
/// </summary>
public interface IRelatedThings
{
    /// <summary>Reads what belongs with the thing, keeping to what the person may open.</summary>
    /// <param name="thing">The thing, as its page names it.</param>
    /// <param name="access">The person's access: their role, areas, and the blocks they see (ADR 0047).</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>The links and fixes; none when the module knows of none.</returns>
    Task<RelatedThings> ReadAsync(ThingId thing, CallerAccess access, CancellationToken cancellationToken);
}
