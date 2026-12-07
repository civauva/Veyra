using Veyra.Core.Security;
using Veyra.Core.Things;

namespace Veyra.Core.Advice;

/// <summary>
/// Counts a thing's rows of the Advice list (ADR 0067), for the Advice area of its strip. The Alerting module
/// implements it, since it stores every source of the list; the Query module's thing summary reads it.
/// </summary>
public interface IAdviceCounts
{
    /// <summary>Counts the thing's rows that the person may see, as the Advice list would list them.</summary>
    /// <param name="thing">The thing, as its page names it.</param>
    /// <param name="access">The person's access: the areas of each source, and what they see (ADR 0047).</param>
    /// <param name="cancellationToken">Cancels the read.</param>
    /// <returns>How many rows; 0 when there are none or the person may see none.</returns>
    Task<int> CountAsync(ThingId thing, CallerAccess access, CancellationToken cancellationToken);
}
