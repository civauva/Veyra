namespace Veyra.Query.Things;

/// <summary>
/// A thing Inventory may list (ADR 0058), as its kind's list found it, before its health is known.
/// </summary>
/// <param name="Target">The thing, resolved to the block its alerts name.</param>
/// <param name="Label">The name a person knows it by: a database server's server, a job's or check's own name.</param>
/// <param name="Detail">
/// A word on where it is: a container's host, a job's service or server, a check's target, a server's engine; null for
/// none.
/// </param>
/// <param name="Silent">Whether nothing arrived from it for longer than the setting allows.</param>
/// <param name="LastSeen">When something last arrived from it; null when that is not known.</param>
internal sealed record ThingCandidate(
    ThingTarget Target,
    string Label,
    string? Detail,
    bool Silent,
    DateTimeOffset? LastSeen);
