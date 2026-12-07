namespace Veyra.Alerting.Routing;

/// <summary>A thing a person follows, with what they call it (ADR 0065).</summary>
/// <param name="Block">The thing, named as its page names it.</param>
/// <param name="Title">
/// What a person calls it: for an uptime check its name, which a follow does not keep since it names the check by ID;
/// for anything else its name.
/// </param>
internal sealed record FollowedThing(FollowedBlock Block, string Title);
